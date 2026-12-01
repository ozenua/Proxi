import { PrismaClient } from "@prisma/client";
import { buildApp } from "../src/app.js";
import { loadEnv } from "../src/env.js";
import { memoryMailer } from "../src/lib/mailer.js";

export const db = new PrismaClient();
export const ORIGIN = "http://localhost:3000";

export async function makeApp() {
  const mailer = memoryMailer();
  const env = loadEnv({ ...process.env, NODE_ENV: "test" });
  const app = await buildApp({ db, mailer, env });
  return { app, mailer };
}

export async function resetDb() {
  await db.$transaction([
    db.activityEvent.deleteMany(),
    db.customerPortalSession.deleteMany(),
    db.customerAccessToken.deleteMany(),
    db.order.deleteMany(),
    db.customer.deleteMany(),
    db.passwordResetToken.deleteMany(),
    db.userSession.deleteMany(),
    db.emailVerification.deleteMany(),
    db.user.deleteMany(),
    db.business.deleteMany(),
  ]);
}

/** Minimal cookie jar for fastify.inject. */
export function jar() {
  const cookies = new Map<string, string>();
  return {
    header: () => [...cookies].map(([k, v]) => `${k}=${v}`).join("; "),
    store(res: { cookies: Array<{ name: string; value: string; maxAge?: number; expires?: Date }> }) {
      for (const c of res.cookies) {
        const cleared = c.value === "" || c.maxAge === 0 || (c.expires && c.expires.getTime() < Date.now());
        if (cleared) cookies.delete(c.name);
        else cookies.set(c.name, c.value);
      }
    },
    get: (name: string) => cookies.get(name),
  };
}
