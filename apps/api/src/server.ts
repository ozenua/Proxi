import { buildApp } from "./app.js";
import { loadEnv } from "./env.js";
import { createPrismaClient } from "./lib/db.js";
import { mailerFromEnv } from "./lib/mailer.js";
import { localStorage } from "./lib/storage.js";

const env = loadEnv();
const prisma = createPrismaClient(env.DATABASE_URL);
console.info(
  env.RESEND_API_KEY
    ? `Email: sending with Resend from ${env.MAIL_FROM}`
    : env.NODE_ENV === "production"
      ? "Email: RESEND_API_KEY not set — email sending is disabled"
      : "Email: RESEND_API_KEY not set — emails are printed here",
);
const app = await buildApp({ db: prisma, mailer: mailerFromEnv(env), env, storage: localStorage(env.STORAGE_DIR) });

try {
  await app.listen({ port: env.PORT, host: "0.0.0.0" });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

// Check the database once at startup and explain the common failure.
prisma.$connect().catch((err: Error) => {
  const host = /at `([^`]+)`/.exec(err.message)?.[1] ?? "the database";
  console.error(`\nDatabase: can't reach ${host}.`);
  if (/^db\.[a-z0-9]+\.supabase\.co/.test(host)) {
    console.error(
      "Supabase's direct host is IPv6-only. On an IPv4-only network, set DATABASE_URL to the\n" +
        "Session pooler string (Supabase dashboard → Connect → Session pooler, port 5432).\n",
    );
  }
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  });
}
