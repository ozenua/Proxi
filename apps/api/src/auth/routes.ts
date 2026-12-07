import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Deps } from "../app.js";
import { audit } from "../lib/audit.js";
import { AUTH, COOKIES } from "../lib/constants.js";
import { hashToken, numericCode, randomToken, safeEqual } from "../lib/crypto.js";
import { AppError } from "../lib/errors.js";
import { emailField, ok, parse, retryAfterSeconds } from "../lib/http.js";
import { getDummyHash, hashPassword, passwordIssues, verifyPassword } from "../lib/password.js";
import { clearUserSessionCookie, cookieOptions, readUserSession, requireUser, startUserSession } from "./session.js";

const nameField = (label: string) =>
  z
    .string({ error: `Enter your ${label}.` })
    .trim()
    .min(1, { error: `Enter your ${label}.` })
    .max(80, { error: `Use 80 characters or fewer.` });

const passwordField = z
  .string({ error: "Enter a password." })
  .max(200, { error: "Use 200 characters or fewer." })
  .superRefine((value, ctx) => {
    if (passwordIssues(value).length) {
      ctx.addIssue({ code: "custom", message: "Use 8+ characters with a number, upper & lower case and a symbol." });
    }
  });

const codeHash = (email: string, code: string) => hashToken(`signup:${email}:${code}`);

/** Stricter limits on credential-bearing endpoints, per client IP. */
const strict = { rateLimit: { max: 10, timeWindow: "1 minute" } };

export function authRoutes({ db, mailer, env }: Deps) {
  return async function (app: FastifyInstance) {
    // ── Sign up ─────────────────────────────────────────────────────────────

    /** Step 1 (and resend): send a 6-digit code to the email. */
    app.post("/signup/start", { config: strict }, async (request) => {
      const { email } = parse(z.object({ email: emailField }), request.body);

      if (await db.user.findUnique({ where: { email }, select: { id: true } })) {
        // The design surfaces this explicitly ("This email already has a Proxi account").
        throw new AppError("EMAIL_TAKEN", "This email already has a Proxi account.");
      }

      const latest = await db.emailVerification.findFirst({
        where: { email, consumedAt: null },
        orderBy: { createdAt: "desc" },
      });
      if (latest) {
        const resendAt = new Date(latest.createdAt.getTime() + AUTH.CODE_RESEND_COOLDOWN_MS);
        if (resendAt > new Date()) {
          // Idempotent for a double-submit: report the existing code's timings.
          return ok(request, verificationView(email, latest.expiresAt, resendAt));
        }
      }

      const code = numericCode(AUTH.CODE_LENGTH);
      const now = Date.now();
      const record = await db.emailVerification.create({
        data: {
          email,
          codeHash: codeHash(email, code),
          attemptsLeft: AUTH.CODE_MAX_ATTEMPTS,
          expiresAt: new Date(now + AUTH.CODE_TTL_MS),
        },
      });
      await mailer.send({ kind: "signup_code", to: email, code });
      await audit(db, { eventType: "auth.signup.code_sent", actorType: "anonymous", entityType: "EmailVerification", entityId: record.id });

      return ok(request, verificationView(email, record.expiresAt, new Date(now + AUTH.CODE_RESEND_COOLDOWN_MS)));
    });

    /** Step 2: verify the code; on success issue a short-lived sign-up ticket cookie. */
    app.post("/signup/verify", { config: strict }, async (request, reply) => {
      const { email, code } = parse(
        z.object({ email: emailField, code: z.string().trim().regex(/^\d{6}$/, { error: "Enter the 6-digit code." }) }),
        request.body,
      );

      const record = await db.emailVerification.findFirst({
        where: { email, consumedAt: null, verifiedAt: null },
        orderBy: { createdAt: "desc" },
      });
      if (!record) throw new AppError("CODE_EXPIRED", "That code has expired. Request a new one.");
      if (record.expiresAt <= new Date()) throw new AppError("CODE_EXPIRED", "That code has expired. Request a new one.");
      if (record.attemptsLeft <= 0) {
        throw new AppError("TOO_MANY_ATTEMPTS", "Too many incorrect attempts. Request a new code.", { attempts_left: 0 });
      }

      if (!safeEqual(record.codeHash, codeHash(email, code))) {
        const { attemptsLeft } = await db.emailVerification.update({
          where: { id: record.id },
          data: { attemptsLeft: { decrement: 1 } },
        });
        if (attemptsLeft <= 0) {
          throw new AppError("TOO_MANY_ATTEMPTS", "Too many incorrect attempts. Request a new code.", { attempts_left: 0 });
        }
        throw new AppError("INVALID_CODE", "That code isn’t right.", { attempts_left: attemptsLeft });
      }

      const ticket = randomToken();
      await db.emailVerification.update({
        where: { id: record.id },
        data: {
          verifiedAt: new Date(),
          ticketHash: hashToken(ticket),
          ticketExpiresAt: new Date(Date.now() + AUTH.SIGNUP_TICKET_TTL_MS),
        },
      });
      reply.setCookie(COOKIES.SIGNUP_TICKET, ticket, cookieOptions(env, AUTH.SIGNUP_TICKET_TTL_MS));
      await audit(db, { eventType: "auth.signup.email_verified", actorType: "anonymous", entityType: "EmailVerification", entityId: record.id });
      return ok(request, { email });
    });

    /** Lets the account-details screen confirm the ticket is still valid. */
    app.get("/signup/ticket", async (request) => {
      const record = await readTicket(request);
      return ok(request, { email: record.email });
    });

    /** Step 3: create the user + business workspace and sign in. */
    app.post("/signup/complete", { config: strict }, async (request, reply) => {
      const body = parse(
        z.object({
          firstName: nameField("first name"),
          lastName: nameField("last name"),
          businessName: nameField("business name"),
          password: passwordField,
        }),
        request.body,
      );
      const ticket = await readTicket(request);
      const passwordHash = await hashPassword(body.password);

      const user = await db.$transaction(async (tx) => {
        // Consume first so a concurrent double-submit cannot create two accounts.
        const consumed = await tx.emailVerification.updateMany({
          where: { id: ticket.id, consumedAt: null },
          data: { consumedAt: new Date() },
        });
        if (consumed.count === 0) throw new AppError("SIGNUP_TICKET_INVALID", "This sign-up session has ended. Start again.");
        if (await tx.user.findUnique({ where: { email: ticket.email }, select: { id: true } })) {
          throw new AppError("EMAIL_TAKEN", "This email already has a Proxi account.");
        }
        const business = await tx.business.create({ data: { name: body.businessName } });
        return tx.user.create({
          data: {
            email: ticket.email,
            firstName: body.firstName,
            lastName: body.lastName,
            passwordHash,
            emailVerifiedAt: ticket.verifiedAt ?? new Date(),
            businessId: business.id,
          },
          include: { business: true },
        });
      });

      reply.clearCookie(COOKIES.SIGNUP_TICKET, cookieOptions(env));
      await startUserSession(db, env, reply, { userId: user.id, userAgent: request.headers["user-agent"] });
      await audit(db, { eventType: "auth.signup.completed", actorType: "user", actorId: user.id, businessId: user.businessId, entityType: "User", entityId: user.id });
      return ok(request, { user: userView(user), business: businessView(user.business) });
    });

    // ── Log in / out ────────────────────────────────────────────────────────

    app.post("/login", { config: strict }, async (request, reply) => {
      const { email, password } = parse(
        z.object({ email: emailField, password: z.string({ error: "Enter your password." }).min(1, { error: "Enter your password." }).max(200) }),
        request.body,
      );
      const user = await db.user.findUnique({ where: { email }, include: { business: true } });

      if (!user) {
        await verifyPassword(password, await getDummyHash()); // uniform timing
        throw invalidCredentials();
      }
      if (user.lockedUntil && user.lockedUntil > new Date()) {
        throw lockedError(user.lockedUntil);
      }

      if (!(await verifyPassword(password, user.passwordHash))) {
        const failures = user.failedLoginCount + 1;
        const lock = failures >= AUTH.LOGIN_MAX_FAILURES;
        const lockedUntil = lock ? new Date(Date.now() + AUTH.LOGIN_LOCK_MS) : null;
        await db.user.update({
          where: { id: user.id },
          data: { failedLoginCount: lock ? 0 : failures, lockedUntil },
        });
        await audit(db, { eventType: lock ? "auth.login.locked" : "auth.login.failed", actorType: "anonymous", businessId: user.businessId, entityType: "User", entityId: user.id });
        if (lockedUntil) throw lockedError(lockedUntil);
        throw invalidCredentials();
      }

      await db.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null } });
      // Signing in reactivates a deactivated workspace (Settings → Security).
      const reactivated = Boolean(user.business.deactivatedAt);
      if (reactivated) {
        user.business = await db.business.update({ where: { id: user.businessId }, data: { deactivatedAt: null } });
        await audit(db, { eventType: "workspace.reactivated", actorType: "user", actorId: user.id, businessId: user.businessId, entityType: "Business", entityId: user.businessId });
      }
      await startUserSession(db, env, reply, { userId: user.id, userAgent: request.headers["user-agent"] });
      await audit(db, { eventType: "auth.login.succeeded", actorType: "user", actorId: user.id, businessId: user.businessId });
      return ok(request, { user: userView(user), business: businessView(user.business), reactivated });
    });

    app.post("/logout", async (request, reply) => {
      const session = await readUserSession(db, request);
      if (session) {
        await db.userSession.update({ where: { id: session.sessionId }, data: { revokedAt: new Date() } });
      }
      clearUserSessionCookie(env, reply);
      return ok(request, { signed_out: true });
    });

    app.get("/me", { preHandler: requireUser(db) }, async (request) => {
      const user = await db.user.findUniqueOrThrow({ where: { id: request.user!.userId }, include: { business: true } });
      return ok(request, { user: userView(user), business: businessView(user.business) });
    });

    // ── Password recovery ──────────────────────────────────────────────────

    /** Always succeeds so the response does not reveal whether an account exists. */
    app.post("/password/forgot", { config: strict }, async (request) => {
      const { email } = parse(z.object({ email: emailField }), request.body);
      const resendAt = new Date(Date.now() + AUTH.PASSWORD_RESET_RESEND_COOLDOWN_MS);
      const user = await db.user.findUnique({ where: { email } });

      if (user) {
        const recent = await db.passwordResetToken.findFirst({
          where: { userId: user.id, createdAt: { gt: new Date(Date.now() - AUTH.PASSWORD_RESET_RESEND_COOLDOWN_MS) } },
        });
        if (!recent) {
          const token = randomToken();
          await db.passwordResetToken.create({
            data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + AUTH.PASSWORD_RESET_TTL_MS) },
          });
          // Token travels in the URL fragment, which browsers never send to servers.
          await mailer.send({ kind: "password_reset", to: email, url: `${env.WEB_ORIGIN}/reset-password#token=${token}` });
          await audit(db, { eventType: "auth.password_reset.requested", actorType: "anonymous", businessId: user.businessId, entityType: "User", entityId: user.id });
        }
      }
      return ok(request, { email, resend_available_at: resendAt.toISOString(), expires_in_minutes: AUTH.PASSWORD_RESET_TTL_MS / 60000 });
    });

    app.post("/password/reset/check", { config: strict }, async (request) => {
      const { token } = parse(z.object({ token: z.string().min(16).max(256) }), request.body);
      await findUsableResetToken(token);
      return ok(request, { valid: true });
    });

    app.post("/password/reset", { config: strict }, async (request, reply) => {
      const { token, password } = parse(z.object({ token: z.string().min(16).max(256), password: passwordField }), request.body);
      const reset = await findUsableResetToken(token);
      const passwordHash = await hashPassword(password);

      await db.$transaction(async (tx) => {
        const used = await tx.passwordResetToken.updateMany({ where: { id: reset.id, usedAt: null }, data: { usedAt: new Date() } });
        if (used.count === 0) throw resetInvalid();
        await tx.user.update({ where: { id: reset.userId }, data: { passwordHash, passwordChangedAt: new Date(), failedLoginCount: 0, lockedUntil: null } });
        // Invalidate every other outstanding link and sign out all devices.
        await tx.passwordResetToken.updateMany({ where: { userId: reset.userId, usedAt: null }, data: { usedAt: new Date() } });
        await tx.userSession.updateMany({ where: { userId: reset.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      });

      // Sign in this device so "Continue to Proxi" lands in the workspace.
      await startUserSession(db, env, reply, { userId: reset.userId, userAgent: request.headers["user-agent"] });
      await audit(db, { eventType: "auth.password_reset.completed", actorType: "user", actorId: reset.userId, entityType: "User", entityId: reset.userId });
      return ok(request, { updated: true });
    });

    // ── Email change (Settings → My account) ───────────────────────────────

    /** Opened from the link sent to the new address. Works without a session, like password reset. */
    app.post("/email/confirm", { config: strict }, async (request) => {
      const { token } = parse(z.object({ token: z.string().min(16).max(256) }), request.body);
      const user = await db.user.findUnique({ where: { pendingEmailTokenHash: hashToken(token) } });
      if (!user || !user.pendingEmail || !user.pendingEmailExpiresAt || user.pendingEmailExpiresAt <= new Date()) {
        throw new AppError("EMAIL_CHANGE_INVALID", "This confirmation link is invalid or has expired. Change your email again from Settings.");
      }
      const newEmail = user.pendingEmail;
      if (await db.user.findUnique({ where: { email: newEmail }, select: { id: true } })) {
        await db.user.update({ where: { id: user.id }, data: { pendingEmail: null, pendingEmailTokenHash: null, pendingEmailExpiresAt: null } });
        throw new AppError("EMAIL_TAKEN", "This email already has a Proxi account.");
      }
      await db.user.update({ where: { id: user.id }, data: { email: newEmail, pendingEmail: null, pendingEmailTokenHash: null, pendingEmailExpiresAt: null } });
      try {
        await mailer.send({ kind: "security_alert", to: user.email, change: "email_changed", newEmail });
      } catch (err) {
        console.error("security alert failed", { err });
      }
      await audit(db, { eventType: "auth.email.changed", actorType: "user", actorId: user.id, businessId: user.businessId, entityType: "User", entityId: user.id });
      return ok(request, { email: newEmail });
    });

    // ── Google ─────────────────────────────────────────────────────────────

    app.get("/google", async () => {
      // Shown in the design; needs an OAuth client before it can be enabled.
      throw new AppError("NOT_IMPLEMENTED", "Google sign-in isn’t available yet. Continue with email instead.");
    });

    // ── helpers ────────────────────────────────────────────────────────────

    async function readTicket(request: FastifyRequest) {
      const ticket = request.cookies[COOKIES.SIGNUP_TICKET];
      if (!ticket) throw new AppError("SIGNUP_TICKET_INVALID", "This sign-up session has ended. Start again.");
      const record = await db.emailVerification.findUnique({ where: { ticketHash: hashToken(ticket) } });
      if (!record || record.consumedAt || !record.ticketExpiresAt || record.ticketExpiresAt <= new Date()) {
        throw new AppError("SIGNUP_TICKET_INVALID", "This sign-up session has ended. Start again.");
      }
      return record;
    }

    async function findUsableResetToken(token: string) {
      const reset = await db.passwordResetToken.findUnique({ where: { tokenHash: hashToken(token) } });
      if (!reset || reset.usedAt || reset.expiresAt <= new Date()) throw resetInvalid();
      return reset;
    }
  };
}

function verificationView(email: string, expiresAt: Date, resendAt: Date) {
  return {
    email,
    code_length: AUTH.CODE_LENGTH,
    expires_at: expiresAt.toISOString(),
    resend_available_at: resendAt.toISOString(),
  };
}

function businessView(business: { id: string; name: string; setupStatus: string; landingPage?: string; timeFormat?: string; dateFormat?: string; currency?: string }) {
  return {
    id: business.id,
    name: business.name,
    setup_status: business.setupStatus,
    landing_page: business.landingPage ?? "overview",
    time_format: business.timeFormat ?? "12h",
    date_format: business.dateFormat ?? "DD/MM/YYYY",
    currency: business.currency ?? "NGN",
  };
}

function userView(user: { id: string; email: string; firstName: string; lastName: string; avatarMime?: string | null; avatarUpdatedAt?: Date | null }) {
  return {
    id: user.id,
    email: user.email,
    first_name: user.firstName,
    last_name: user.lastName,
    photo_url: user.avatarMime && user.avatarUpdatedAt ? `/api/v1/settings/account/photo?v=${user.avatarUpdatedAt.getTime()}` : null,
  };
}

function invalidCredentials() {
  return new AppError("INVALID_CREDENTIALS", "Email or password is incorrect.", {
    max_attempts: AUTH.LOGIN_MAX_FAILURES,
    lock_minutes: AUTH.LOGIN_LOCK_MS / 60000,
  });
}

function lockedError(until: Date) {
  return new AppError("ACCOUNT_LOCKED", "Too many attempts. Sign-in is paused for a while.", {
    retry_after_seconds: retryAfterSeconds(until),
  });
}

function resetInvalid() {
  return new AppError("RESET_TOKEN_INVALID", "This reset link is invalid or has expired. Request a new one.");
}
