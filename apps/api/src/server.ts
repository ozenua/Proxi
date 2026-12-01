import { buildApp } from "./app.js";
import { loadEnv } from "./env.js";
import { prisma } from "./lib/db.js";
import { consoleMailer } from "./lib/mailer.js";

const env = loadEnv();
const app = await buildApp({ db: prisma, mailer: consoleMailer, env });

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
