import { readFileSync } from "node:fs";
import path from "node:path";
import { buildApp } from "./app.js";
import { loadEnv } from "./env.js";
import { createPrismaClient } from "./lib/db.js";
import { mailerFromEnv } from "./lib/mailer.js";
import { localStorage, r2HttpBucket, r2Storage } from "./lib/storage.js";

const env = loadEnv();
const production = env.NODE_ENV === "production";

// Production (e.g. Render) must not lose uploads on redeploy or talk to the
// database without verified TLS. Fail fast with a clear message instead.
if (production && !env.R2_BUCKET) {
  throw new Error("Production needs R2 storage: set R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY.");
}
if (production && !env.DATABASE_CA_CERT_FILE) {
  throw new Error("Production needs a verified database connection: set DATABASE_CA_CERT_FILE (see apps/api/certs/).");
}

const ca = env.DATABASE_CA_CERT_FILE ? readFileSync(path.resolve(env.DATABASE_CA_CERT_FILE), "utf8") : null;
// Supabase's session pooler allows a limited number of clients per project.
const prisma = createPrismaClient(env.DATABASE_URL, { ca, max: production ? 5 : undefined });
const storage = env.R2_BUCKET
  ? r2Storage(
      r2HttpBucket({ accountId: env.R2_ACCOUNT_ID!, bucket: env.R2_BUCKET, accessKeyId: env.R2_ACCESS_KEY_ID!, secretAccessKey: env.R2_SECRET_ACCESS_KEY! }),
    )
  : localStorage(env.STORAGE_DIR);

console.info(`Database: ${ca ? "TLS with certificate verification" : "TLS not configured (development only)"}`);
console.info(`Uploads: ${env.R2_BUCKET ? `Cloudflare R2 bucket "${env.R2_BUCKET}"` : `local folder ${env.STORAGE_DIR} (development only)`}`);
console.info(
  env.RESEND_API_KEY
    ? `Email: sending with Resend from ${env.MAIL_FROM}`
    : env.NODE_ENV === "production"
      ? "Email: RESEND_API_KEY not set — email sending is disabled"
      : "Email: RESEND_API_KEY not set — emails are printed here",
);
const app = await buildApp({ db: prisma, mailer: mailerFromEnv(env), env, storage });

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
