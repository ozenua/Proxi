import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

/** URL-safe, 256-bit random token. Used for sessions, links and tickets. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** Tokens are high-entropy, so a fast hash is sufficient for storage lookups. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function numericCode(length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) out += randomInt(0, 10).toString();
  return out;
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}
