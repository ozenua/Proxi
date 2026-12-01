import { buildApp } from "./app.js";
import { loadEnv } from "./env.js";
import { prisma } from "./lib/db.js";
import { mailerFromEnv } from "./lib/mailer.js";
import { localStorage } from "./lib/storage.js";

const env = loadEnv();
console.info(env.RESEND_API_KEY ? `Email: sending with Resend from ${env.MAIL_FROM}` : "Email: RESEND_API_KEY not set — emails are printed here");
const app = await buildApp({ db: prisma, mailer: mailerFromEnv(env), env, storage: localStorage(env.STORAGE_DIR) });

try {
  await app.listen({ port: env.PORT, host: "0.0.0.0" });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  });
}
