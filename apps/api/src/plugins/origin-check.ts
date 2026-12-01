import type { FastifyReply, FastifyRequest } from "fastify";
import { AppError } from "../lib/errors.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF defence-in-depth alongside SameSite=Lax cookies: state-changing
 * requests from a browser must come from the web app's origin.
 * Requests without Origin/Referer (server-to-server, curl) are allowed; they
 * cannot carry a victim's cookies.
 */
export function originCheck(webOrigin: string) {
  const allowed = new URL(webOrigin).origin;
  return async (request: FastifyRequest, _reply: FastifyReply) => {
    if (SAFE_METHODS.has(request.method)) return;
    const origin = request.headers.origin ?? refererOrigin(request.headers.referer);
    if (origin && origin !== allowed) {
      throw new AppError("PERMISSION_DENIED", "This request was blocked.");
    }
  };
}

function refererOrigin(referer: string | undefined) {
  if (!referer) return undefined;
  try {
    return new URL(referer).origin;
  } catch {
    return "invalid";
  }
}
