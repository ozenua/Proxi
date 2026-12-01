import type { FastifyReply, FastifyRequest } from "fastify";
import type { CookieSerializeOptions } from "@fastify/cookie";
import type { Env } from "../env.js";
import { AUTH, COOKIES } from "../lib/constants.js";
import { hashToken, randomToken } from "../lib/crypto.js";
import type { Db } from "../lib/db.js";
import { AppError } from "../lib/errors.js";

export type AuthedUser = {
  sessionId: string;
  userId: string;
  businessId: string;
};

declare module "fastify" {
  interface FastifyRequest {
    user?: AuthedUser;
  }
}

export function cookieOptions(env: Env, maxAgeMs?: number): CookieSerializeOptions {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: "lax",
    path: "/",
    ...(maxAgeMs ? { maxAge: Math.floor(maxAgeMs / 1000) } : {}),
  };
}

export async function startUserSession(
  db: Db,
  env: Env,
  reply: FastifyReply,
  input: { userId: string; userAgent?: string },
) {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + AUTH.SESSION_TTL_MS);
  await db.userSession.create({
    data: {
      userId: input.userId,
      tokenHash: hashToken(token),
      expiresAt,
      userAgent: input.userAgent?.slice(0, 255),
    },
  });
  reply.setCookie(COOKIES.SESSION, token, cookieOptions(env, AUTH.SESSION_TTL_MS));
  return { expiresAt };
}

export function clearUserSessionCookie(env: Env, reply: FastifyReply) {
  reply.clearCookie(COOKIES.SESSION, cookieOptions(env));
}

/** Resolves the designer session from the cookie, or null. */
export async function readUserSession(db: Db, request: FastifyRequest): Promise<AuthedUser | null> {
  const token = request.cookies[COOKIES.SESSION];
  if (!token) return null;
  const session = await db.userSession.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: { select: { businessId: true } } },
  });
  if (!session || session.revokedAt || session.expiresAt <= new Date()) return null;

  // Throttle last-seen writes to once a minute.
  if (Date.now() - session.lastSeenAt.getTime() > 60_000) {
    await db.userSession.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } });
  }
  return { sessionId: session.id, userId: session.userId, businessId: session.user.businessId };
}

export function requireUser(db: Db) {
  return async (request: FastifyRequest) => {
    const user = await readUserSession(db, request);
    if (!user) throw new AppError("UNAUTHENTICATED", "Please log in to continue.");
    request.user = user;
  };
}
