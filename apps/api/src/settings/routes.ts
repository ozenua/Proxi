import type { Business, User } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Deps } from "../app.js";
import { clearUserSessionCookie, requireUser } from "../auth/session.js";
import { audit } from "../lib/audit.js";
import { hashToken, randomToken } from "../lib/crypto.js";
import { AppError } from "../lib/errors.js";
import { emailField, ok, parse } from "../lib/http.js";
import { hashPassword, passwordIssues, verifyPassword } from "../lib/password.js";
import { phoneField, splitPhone } from "../lib/phone.js";
import { BUSINESS_CATEGORIES, CURRENCIES, DATE_FORMATS, isTimeZone, LOGO, sniffImage } from "../workspace/options.js";
import { NOTIFICATION_KEYS, NOTIFICATION_ROWS, readPrefs, type NotificationKey } from "./notifications.js";

export const TIME_FORMATS = ["12h", "24h"] as const;
export const MEASUREMENT_UNITS = ["cm", "in"] as const;
export const LANDING_PAGES = ["overview", "orders", "activity"] as const;
const EMAIL_CHANGE_TTL_MS = 24 * 60 * 60 * 1000;

const trimmedOptional = (max: number, message: string) =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((v) => v?.trim() || null)
    .refine((v) => v === null || v.length <= max, { error: message });

const businessPhone = z
  .union([z.string(), z.null()])
  .optional()
  .transform((v) => v?.trim().replace(/\s+/g, " ") || null)
  .refine((v) => v === null || (/^\+?[0-9][0-9 ()-]{5,22}$/.test(v) && v.replace(/\D/g, "").length >= 7), {
    error: "Enter a phone number like +234 901 438 5683.",
  });

const website = z
  .union([z.string(), z.null()])
  .optional()
  .transform((raw, ctx) => {
    const v = raw?.trim();
    if (!v) return null;
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `https://${v}`;
    try {
      const url = new URL(withScheme);
      if ((url.protocol === "https:" || url.protocol === "http:") && url.hostname.includes(".") && withScheme.length <= 200) return url.toString();
    } catch {
      /* fall through */
    }
    ctx.addIssue({ code: "custom", message: "Enter a valid website address, like ozstudio.co." });
    return z.NEVER;
  });

const instagram = z
  .union([z.string(), z.null()])
  .optional()
  .transform((raw, ctx) => {
    let v = raw?.trim() ?? "";
    if (!v) return null;
    v = v.replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/\/$/, "").replace(/^@/, "");
    if (!/^[A-Za-z0-9._]{1,30}$/.test(v)) {
      ctx.addIssue({ code: "custom", message: "Enter an Instagram handle like @ozstudio." });
      return z.NEVER;
    }
    return `@${v}`;
  });

const passwordField = z
  .string({ error: "Enter a new password." })
  .max(200, { error: "Use 200 characters or fewer." })
  .superRefine((value, ctx) => {
    if (passwordIssues(value).length) ctx.addIssue({ code: "custom", message: "Use 8+ characters with a number, upper & lower case and a symbol." });
  });

/**
 * Settings (dev notes §7): My account, Business profile, Workspace
 * preferences, Notifications, Customer portal and Security. Each section
 * saves on its own. Everything is scoped to the signed-in designer and their
 * workspace.
 */
export function settingsRoutes({ db, mailer, env }: Deps) {
  return async function (app: FastifyInstance) {
    app.addHook("preHandler", requireUser(db));
    app.addContentTypeParser([...LOGO.TYPES], { parseAs: "buffer", bodyLimit: LOGO.MAX_BYTES }, (_req, body, done) => done(null, body));

    const load = async (request: FastifyRequest) => {
      const user = await db.user.findUniqueOrThrow({ where: { id: request.user!.userId }, include: { business: true } });
      return { user, business: user.business };
    };
    const log = (request: FastifyRequest, eventType: string, metadata?: Record<string, unknown>, entity: "User" | "Business" = "Business") =>
      audit(db, {
        eventType,
        actorType: "user",
        actorId: request.user!.userId,
        businessId: request.user!.businessId,
        entityType: entity,
        entityId: entity === "User" ? request.user!.userId : request.user!.businessId,
        metadata,
      });

    app.get("/settings", async (request) => {
      const { user, business } = await load(request);
      const activeOrders = await db.order.count({ where: { businessId: business.id, status: "active" } });
      return ok(request, settingsView(user, business, activeOrders));
    });

    // ── My account ───────────────────────────────────────────────────────

    app.put("/settings/account", async (request) => {
      const body = parse(
        z.object({
          full_name: z
            .string({ error: "Full name is required." })
            .trim()
            .min(1, { error: "Full name is required." })
            .max(120, { error: "Use 120 characters or fewer." }),
          phone: phoneField("phone number"),
          email: emailField,
        }),
        request.body,
      );
      const { user } = await load(request);
      const [firstName, ...rest] = body.full_name.split(/\s+/);
      await db.user.update({ where: { id: user.id }, data: { firstName: firstName!, lastName: rest.join(" "), phone: body.phone } });

      let emailSent = false;
      if (body.email !== user.email && body.email !== user.pendingEmail) {
        if (await db.user.findUnique({ where: { email: body.email }, select: { id: true } })) {
          throw new AppError("VALIDATION_ERROR", "Some fields need attention.", { fields: { email: "This email already has a Proxi account." } });
        }
        const token = randomToken();
        await db.user.update({
          where: { id: user.id },
          data: { pendingEmail: body.email, pendingEmailTokenHash: hashToken(token), pendingEmailExpiresAt: new Date(Date.now() + EMAIL_CHANGE_TTL_MS) },
        });
        // Token travels in the URL fragment, which browsers never send to servers.
        await mailer.send({ kind: "email_change", to: body.email, url: `${env.WEB_ORIGIN}/verify-email#token=${token}` });
        emailSent = true;
      } else if (body.email === user.email && user.pendingEmail) {
        // Typing the current email back cancels a pending change.
        await db.user.update({ where: { id: user.id }, data: { pendingEmail: null, pendingEmailTokenHash: null, pendingEmailExpiresAt: null } });
      }
      await log(request, "account.updated", emailSent ? { email_change_requested: true } : undefined, "User");
      const fresh = await load(request);
      return ok(request, { ...accountView(fresh.user), email_verification_sent: emailSent });
    });

    app.post("/settings/account/email/cancel", async (request) => {
      await db.user.update({ where: { id: request.user!.userId }, data: { pendingEmail: null, pendingEmailTokenHash: null, pendingEmailExpiresAt: null } });
      return ok(request, accountView((await load(request)).user));
    });

    app.put("/settings/account/photo", async (request) => {
      const body = request.body;
      if (!Buffer.isBuffer(body) || body.length === 0) throw new AppError("UNSUPPORTED_FILE_TYPE", "Upload a JPG, PNG or WebP image.");
      const mime = sniffImage(body);
      if (!mime) throw new AppError("UNSUPPORTED_FILE_TYPE", "Upload a JPG, PNG or WebP image.");
      const user = await db.user.update({ where: { id: request.user!.userId }, data: { avatar: new Uint8Array(body), avatarMime: mime, avatarUpdatedAt: new Date() } });
      await log(request, "account.photo_updated", undefined, "User");
      return ok(request, accountView(user));
    });

    app.delete("/settings/account/photo", async (request) => {
      const user = await db.user.update({ where: { id: request.user!.userId }, data: { avatar: null, avatarMime: null, avatarUpdatedAt: new Date() } });
      await log(request, "account.photo_removed", undefined, "User");
      return ok(request, accountView(user));
    });

    app.get("/settings/account/photo", async (request, reply) => {
      const user = await db.user.findUniqueOrThrow({ where: { id: request.user!.userId }, select: { avatar: true, avatarMime: true } });
      if (!user.avatar || !user.avatarMime) throw new AppError("RESOURCE_NOT_FOUND", "No photo uploaded.");
      reply.header("Content-Type", user.avatarMime).header("Content-Disposition", "inline").header("Content-Security-Policy", "default-src 'none'; sandbox").header("Cache-Control", "private, max-age=300");
      return reply.send(Buffer.from(user.avatar));
    });

    // ── Business profile ─────────────────────────────────────────────────

    app.put("/settings/business", async (request) => {
      const body = parse(
        z.object({
          name: z
            .string({ error: "Business name is required." })
            .trim()
            .min(1, { error: "Business name is required." })
            .max(80, { error: "Keep the business name under 80 characters." }),
          category: z.union([z.enum(BUSINESS_CATEGORIES, { error: "Choose a specialty." }), z.null()]).optional(),
          description: trimmedOptional(500, "Keep the description under 500 characters."),
          location: trimmedOptional(120, "Keep the location under 120 characters."),
          brand_color: z
            .union([z.literal(""), z.null(), z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, { error: "Use a hex colour like #111111." })])
            .optional()
            .transform((v) => (v ? v.toUpperCase() : null)),
          contact_email: z
            .union([z.literal(""), z.null(), emailField])
            .optional()
            .transform((v) => v || null),
          phone: businessPhone,
          address: trimmedOptional(200, "Keep the address under 200 characters."),
          website,
          instagram,
          show_email: z.boolean(),
          show_phone: z.boolean(),
          show_address: z.boolean(),
          show_website: z.boolean(),
          show_instagram: z.boolean(),
        }),
        request.body,
      );
      const business = await db.business.update({
        where: { id: request.user!.businessId },
        data: {
          name: body.name,
          displayName: body.name,
          category: body.category ?? null,
          description: body.description,
          location: body.location,
          brandColor: body.brand_color,
          contactEmail: body.contact_email,
          phone: body.phone,
          address: body.address,
          website: body.website,
          instagram: body.instagram,
          showEmail: body.show_email,
          showPhone: body.show_phone,
          showAddress: body.show_address,
          showWebsite: body.show_website,
          showInstagram: body.show_instagram,
        },
      });
      await log(request, "workspace.profile_updated");
      return ok(request, businessProfileView(business));
    });

    // ── Workspace preferences ────────────────────────────────────────────

    app.put("/settings/preferences", async (request) => {
      const body = parse(
        z.object({
          currency: z.enum(CURRENCIES, { error: "Choose a currency." }),
          time_zone: z.string({ error: "Choose a time zone." }).refine(isTimeZone, { error: "Choose a time zone." }),
          date_format: z.enum(DATE_FORMATS, { error: "Choose a date format." }),
          time_format: z.enum(TIME_FORMATS, { error: "Choose a time format." }),
          measurement_unit: z.enum(MEASUREMENT_UNITS, { error: "Choose a measurement unit." }),
          reference_prefix: z
            .string({ error: "Choose a reference format." })
            .trim()
            .toUpperCase()
            .regex(/^[A-Z]{2,5}$/, { error: "Use 2 to 5 letters." }),
          landing_page: z.enum(LANDING_PAGES, { error: "Choose a landing page." }),
        }),
        request.body,
      );
      // Currency only changes how amounts are shown; stored payments keep their own currency.
      const business = await db.business.update({
        where: { id: request.user!.businessId },
        data: {
          currency: body.currency,
          timeZone: body.time_zone,
          dateFormat: body.date_format,
          timeFormat: body.time_format,
          measurementUnit: body.measurement_unit,
          referencePrefix: body.reference_prefix,
          landingPage: body.landing_page,
        },
      });
      await log(request, "workspace.preferences_updated");
      return ok(request, preferencesView(business));
    });

    // ── Notifications ────────────────────────────────────────────────────

    app.put("/settings/notifications", async (request) => {
      const pair = z.object({ in_app: z.boolean(), email: z.boolean() });
      const body = parse(z.object({ prefs: z.record(z.enum(NOTIFICATION_KEYS as [NotificationKey, ...NotificationKey[]]), pair) }), request.body);
      const prefs = readPrefs(body.prefs); // fills gaps and keeps locked rows on
      const user = await db.user.update({ where: { id: request.user!.userId }, data: { notificationPrefs: prefs } });
      await log(request, "account.notifications_updated", undefined, "User");
      return ok(request, notificationsView(user));
    });

    // ── Customer portal ──────────────────────────────────────────────────

    app.put("/settings/portal", async (request) => {
      const body = parse(
        z.object({
          welcome: trimmedOptional(500, "Keep the welcome message under 500 characters."),
          show_production: z.boolean(),
          show_designs: z.boolean(),
          show_fittings: z.boolean(),
          show_payments: z.boolean(),
          show_collection: z.boolean(),
          show_measurements: z.boolean(),
        }),
        request.body,
      );
      const business = await db.business.update({
        where: { id: request.user!.businessId },
        data: {
          portalWelcome: body.welcome,
          portalShowProduction: body.show_production,
          portalShowDesigns: body.show_designs,
          portalShowFittings: body.show_fittings,
          portalShowPayments: body.show_payments,
          portalShowCollection: body.show_collection,
          portalShowMeasurements: body.show_measurements,
        },
      });
      await log(request, "workspace.portal_defaults_updated");
      return ok(request, portalView(business));
    });

    // ── Security ─────────────────────────────────────────────────────────

    app.post("/settings/password", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request) => {
      const body = parse(z.object({ current_password: z.string({ error: "Enter your current password." }).min(1, { error: "Enter your current password." }).max(200), new_password: passwordField }), request.body);
      const { user } = await load(request);
      if (!(await verifyPassword(body.current_password, user.passwordHash))) {
        throw new AppError("VALIDATION_ERROR", "Some fields need attention.", { fields: { current_password: "That password isn’t right." } });
      }
      if (await verifyPassword(body.new_password, user.passwordHash)) {
        throw new AppError("VALIDATION_ERROR", "Some fields need attention.", { fields: { new_password: "Choose a password you haven’t used here." } });
      }
      const now = new Date();
      await db.$transaction([
        db.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(body.new_password), passwordChangedAt: now } }),
        // Keep this device signed in; sign out everywhere else.
        db.userSession.updateMany({ where: { userId: user.id, revokedAt: null, id: { not: request.user!.sessionId } }, data: { revokedAt: now } }),
        db.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: now } }),
      ]);
      await sendAlert({ kind: "security_alert", to: user.email, change: "password_changed" });
      await log(request, "auth.password.changed", undefined, "User");
      return ok(request, { password_changed_at: now.toISOString() });
    });

    app.get("/settings/sessions", async (request) => {
      const sessions = await db.userSession.findMany({
        where: { userId: request.user!.userId, revokedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { lastSeenAt: "desc" },
      });
      return ok(request, { sessions: sessions.map((x) => sessionView(x, request.user!.sessionId)) });
    });

    app.post("/settings/sessions/:sessionId/revoke", async (request) => {
      const { sessionId } = parse(z.object({ sessionId: z.string().min(1).max(64) }), request.params);
      if (sessionId === request.user!.sessionId) throw new AppError("CONFLICT", "To sign out of this device, use Log out.");
      const res = await db.userSession.updateMany({ where: { id: sessionId, userId: request.user!.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      if (res.count === 0) throw new AppError("RESOURCE_NOT_FOUND", "That session has already ended.");
      await log(request, "auth.session.revoked", undefined, "User");
      return ok(request, { revoked: true });
    });

    app.post("/settings/sessions/revoke-others", async (request) => {
      const res = await db.userSession.updateMany({ where: { userId: request.user!.userId, revokedAt: null, id: { not: request.user!.sessionId } }, data: { revokedAt: new Date() } });
      await log(request, "auth.session.revoked_others", { count: res.count }, "User");
      return ok(request, { revoked: res.count });
    });

    /** Pauses the workspace: customer links stop working and everyone is signed out. Signing in reactivates it. */
    app.post("/settings/deactivate", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (request, reply) => {
      const body = parse(z.object({ password: z.string({ error: "Enter your password." }).min(1, { error: "Enter your password." }).max(200) }), request.body);
      const { user, business } = await load(request);
      if (!(await verifyPassword(body.password, user.passwordHash))) {
        throw new AppError("VALIDATION_ERROR", "Some fields need attention.", { fields: { password: "That password isn’t right." } });
      }
      const now = new Date();
      await db.$transaction([
        db.business.update({ where: { id: business.id }, data: { deactivatedAt: now } }),
        db.userSession.updateMany({ where: { user: { businessId: business.id }, revokedAt: null }, data: { revokedAt: now } }),
        db.customerPortalSession.updateMany({ where: { order: { businessId: business.id }, revokedAt: null }, data: { revokedAt: now } }),
      ]);
      await log(request, "workspace.deactivated");
      clearUserSessionCookie(env, reply);
      return ok(request, { deactivated: true });
    });

    async function sendAlert(mail: Parameters<typeof mailer.send>[0]) {
      try {
        await mailer.send(mail);
      } catch (err) {
        console.error("security alert failed", { kind: mail.kind, err });
      }
    }
  };
}

// ── Views ────────────────────────────────────────────────────────────────

function settingsView(user: User, business: Business, activeOrders: number) {
  return {
    account: accountView(user),
    business: businessProfileView(business),
    preferences: preferencesView(business),
    notifications: notificationsView(user),
    portal: portalView(business),
    security: {
      email: user.email,
      email_verified: true,
      password_changed_at: (user.passwordChangedAt ?? user.createdAt).toISOString(),
      active_orders: activeOrders,
      business_name: business.displayName || business.name,
    },
  };
}

export function accountView(u: User) {
  return {
    full_name: [u.firstName, u.lastName].filter(Boolean).join(" "),
    first_name: u.firstName,
    last_name: u.lastName,
    email: u.email,
    pending_email: u.pendingEmail && u.pendingEmailExpiresAt && u.pendingEmailExpiresAt > new Date() ? u.pendingEmail : null,
    phone: splitPhone(u.phone),
    photo_url: u.avatarMime && u.avatarUpdatedAt ? `/api/v1/settings/account/photo?v=${u.avatarUpdatedAt.getTime()}` : null,
    member_since: u.createdAt.toISOString(),
    status: "active" as const,
  };
}

function businessProfileView(b: Business) {
  return {
    name: b.displayName || b.name,
    category: b.category,
    description: b.description,
    location: b.location,
    brand_color: b.brandColor,
    logo_url: b.logoMime && b.logoUpdatedAt ? `/api/v1/workspace/logo?v=${b.logoUpdatedAt.getTime()}` : null,
    contact_email: b.contactEmail,
    phone: b.phone,
    address: b.address,
    website: b.website,
    instagram: b.instagram,
    show_email: b.showEmail,
    show_phone: b.showPhone,
    show_address: b.showAddress,
    show_website: b.showWebsite,
    show_instagram: b.showInstagram,
    updated_at: b.updatedAt.toISOString(),
  };
}

export function preferencesView(b: Business) {
  return {
    currency: b.currency,
    time_zone: b.timeZone,
    date_format: b.dateFormat,
    time_format: b.timeFormat,
    measurement_unit: b.measurementUnit,
    reference_prefix: b.referencePrefix,
    landing_page: b.landingPage,
  };
}

function notificationsView(u: User) {
  return {
    rows: NOTIFICATION_ROWS.map((r) => ({ key: r.key, group: r.group, label: r.label, locked: Boolean(r.locked) })),
    prefs: readPrefs(u.notificationPrefs),
  };
}

function portalView(b: Business) {
  return {
    welcome: b.portalWelcome,
    show_production: b.portalShowProduction,
    show_designs: b.portalShowDesigns,
    show_fittings: b.portalShowFittings,
    show_payments: b.portalShowPayments,
    show_collection: b.portalShowCollection,
    show_measurements: b.portalShowMeasurements,
  };
}

function sessionView(x: { id: string; userAgent: string | null; lastSeenAt: Date; createdAt: Date }, currentId: string) {
  const d = describeDevice(x.userAgent);
  return { id: x.id, device: d.name, kind: d.kind, current: x.id === currentId, last_active_at: x.lastSeenAt.toISOString(), signed_in_at: x.createdAt.toISOString() };
}

/** "Chrome on macOS" from a user-agent string. Good enough for recognising your own devices. */
export function describeDevice(ua: string | null): { name: string; kind: "desktop" | "mobile" } {
  if (!ua) return { name: "Unknown device", kind: "desktop" };
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : null;
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) || /CriOS\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : null;
  const kind = /iPhone|Android.*Mobile|Mobile Safari/.test(ua) ? "mobile" : "desktop";
  if (!browser && !os) return { name: "Unknown device", kind };
  return { name: browser && os ? `${browser} on ${os}` : (browser ?? os)!, kind };
}
