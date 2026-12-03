import { handleAsNodeRequest } from "cloudflare:node";
import { buildApp } from "./app.js";
import { loadEnv } from "./env.js";
import { createPrismaClient } from "./lib/db.js";
import { mailerFromEnv } from "./lib/mailer.js";
import { r2Storage } from "./lib/storage.js";

type WorkerBindings = Env & {
  WEB_ORIGIN?: string;
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
  CUSTOMER_LINK_EXPIRY_DAYS?: string;
};

export default {
  async fetch(request: Request, bindings: WorkerBindings, ctx: ExecutionContext): Promise<Response> {
    if (!bindings.WEB_ORIGIN) throw new Error("Set the WEB_ORIGIN Worker variable to the Proxi staging URL.");

    const env = loadEnv({
      DATABASE_URL: bindings.HYPERDRIVE.connectionString,
      WEB_ORIGIN: bindings.WEB_ORIGIN,
      COOKIE_SECURE: "true",
      CUSTOMER_LINK_EXPIRY_DAYS: bindings.CUSTOMER_LINK_EXPIRY_DAYS,
      RESEND_API_KEY: bindings.RESEND_API_KEY,
      MAIL_FROM: bindings.MAIL_FROM,
      NODE_ENV: "production",
    });
    const prisma = createPrismaClient(bindings.HYPERDRIVE.connectionString);
    let app: Awaited<ReturnType<typeof buildApp>> | undefined;

    try {
      app = await buildApp({
        db: prisma,
        mailer: mailerFromEnv(env),
        env,
        storage: r2Storage(bindings.UPLOADS),
      });
      await app.ready();
      app.server.listen(0);
      const address = app.server.address();
      if (!address || typeof address === "string" || address.port == null) {
        throw new Error("Fastify did not open a Cloudflare Worker HTTP listener.");
      }
      return await handleAsNodeRequest(address.port, request, bindings, ctx);
    } finally {
      ctx.waitUntil(
        (async () => {
          try {
            await app?.close();
          } finally {
            await prisma.$disconnect();
          }
        })(),
      );
    }
  },
} satisfies ExportedHandler<WorkerBindings>;
