import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyError } from "fastify";
import { Prisma } from "@prisma/client";
import type { Env } from "./env.js";
import { settingsRoutes } from "./settings/routes.js";
import { activityRoutes } from "./activity/routes.js";
import { authRoutes } from "./auth/routes.js";
import { customerAccessRoutes } from "./customer-access/routes.js";
import { orderFlowRoutes } from "./orders/flow.js";
import { orderRoutes } from "./orders/routes.js";
import { orderWorkspaceRoutes } from "./orders/workspace.js";
import { customerRoutes } from "./customers/routes.js";
import { portalRoutes } from "./portal/routes.js";
import { workspaceRoutes } from "./workspace/routes.js";
import type { Db } from "./lib/db.js";
import { AppError } from "./lib/errors.js";
import { randomToken } from "./lib/crypto.js";
import type { Mailer } from "./lib/mailer.js";
import { localStorage, type Storage } from "./lib/storage.js";
import { originCheck } from "./plugins/origin-check.js";

export type Deps = { db: Db; mailer: Mailer; env: Env; storage?: Storage };

export async function buildApp(deps: Deps) {
  const app = Fastify({
    logger:
      deps.env.NODE_ENV === "test"
        ? false
        : {
            // Never log bodies, cookies or auth headers: they carry tokens.
            redact: ["req.headers.cookie", "req.headers.authorization", 'res.headers["set-cookie"]'],
          },
    genReqId: () => `req_${randomToken(9)}`,
    trustProxy: true,
    bodyLimit: 64 * 1024,
  });

  await app.register(cookie);
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_req, ctx) =>
      new AppError("RATE_LIMITED", "Too many requests. Please wait a moment and try again.", {
        retry_after_seconds: Math.ceil(ctx.ttl / 1000),
      }),
  });
  app.addHook("onRequest", originCheck(deps.env.WEB_ORIGIN));

  // Security headers for every API response (PRD BE-17: referrer/cache/noindex).
  app.addHook("onSend", async (_req, reply) => {
    reply.header("Cache-Control", "no-store");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("X-Robots-Tag", "noindex, nofollow");
    reply.header("X-Content-Type-Options", "nosniff");
  });

  app.setErrorHandler((err: FastifyError | AppError, request, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.status).send({
        error: { code: err.code, message: err.message, details: err.details },
        meta: { request_id: request.id },
      });
    }
    const status = (err as FastifyError).statusCode;
    if (status === 413) {
      return reply.status(413).send({
        error: { code: "FILE_TOO_LARGE", message: "That file is too large.", details: {} },
        meta: { request_id: request.id },
      });
    }
    if (status === 415) {
      return reply.status(415).send({
        error: { code: "UNSUPPORTED_FILE_TYPE", message: "That file type isn’t supported.", details: {} },
        meta: { request_id: request.id },
      });
    }
    if ((err as FastifyError).validation || status === 400) {
      return reply.status(400).send({
        error: { code: "VALIDATION_ERROR", message: "The request could not be read.", details: {} },
        meta: { request_id: request.id },
      });
    }
    // Database unreachable (wrong host, network, paused project): say so plainly
    // instead of a generic 500 with a stack trace on every request.
    const databaseUnavailable =
      (err as Error).name === "PrismaClientInitializationError" ||
      (err instanceof Prisma.PrismaClientKnownRequestError &&
        ["P1000", "P1001", "P1002", "P1017", "P2024"].includes(err.code));
    if (databaseUnavailable) {
      request.log.error(
        {
          reqId: request.id,
          code: err instanceof Prisma.PrismaClientKnownRequestError ? err.code : "INITIALIZATION_ERROR",
        },
        "database unavailable — check the database connection configuration",
      );
      return reply.status(503).send({
        error: { code: "DATABASE_UNAVAILABLE", message: "Proxi can’t reach its database right now. Please try again shortly.", details: {} },
        meta: { request_id: request.id },
      });
    }
    request.log.error({ err }, "unhandled error");
    return reply.status(500).send({
      error: { code: "INTERNAL_ERROR", message: "Something went wrong on our side. Please try again.", details: {} },
      meta: { request_id: request.id },
    });
  });

  app.setNotFoundHandler((request, reply) =>
    reply.status(404).send({
      error: { code: "RESOURCE_NOT_FOUND", message: "Not found.", details: {} },
      meta: { request_id: request.id },
    }),
  );

  // The API has no pages; send anyone who opens it in a browser to the web app.
  app.get("/", async (_request, reply) => reply.redirect(deps.env.WEB_ORIGIN));
  // Liveness: the process is up (used by the host's health check).
  app.get("/api/v1/health", async () => ({ data: { ok: true } }));
  // Readiness: the database answers and storage is reachable. Reports which
  // part failed, never error details.
  app.get("/api/v1/health/ready", async (_request, reply) => {
    const within = <T,>(p: Promise<T>, ms = 4000) => Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);
    const check = async (fn: () => Promise<unknown>) => within(fn()).then(() => "ok" as const, () => "unavailable" as const);
    const storageForCheck = deps.storage ?? localStorage(deps.env.STORAGE_DIR);
    const [database, storage] = await Promise.all([
      check(() => deps.db.$queryRaw`SELECT 1`),
      // A missing object is a normal answer; only errors (auth, network) fail.
      check(() => storageForCheck.get("health/ready-probe")),
    ]);
    const ok = database === "ok" && storage === "ok";
    return reply.status(ok ? 200 : 503).send({ data: { ok, database, storage } });
  });
  await app.register(authRoutes(deps), { prefix: "/api/v1/auth" });
  await app.register(customerAccessRoutes(deps), { prefix: "/api/v1" });
  await app.register(workspaceRoutes(deps), { prefix: "/api/v1/workspace" });
  await app.register(orderRoutes(deps), { prefix: "/api/v1" });
  const storage = deps.storage ?? localStorage(deps.env.STORAGE_DIR);
  await app.register(orderFlowRoutes({ ...deps, storage }), { prefix: "/api/v1" });
  await app.register(portalRoutes({ ...deps, storage }), { prefix: "/api/v1" });
  await app.register(orderWorkspaceRoutes({ ...deps, storage }), { prefix: "/api/v1" });
  await app.register(customerRoutes(deps), { prefix: "/api/v1" });
  await app.register(activityRoutes(deps), { prefix: "/api/v1" });
  await app.register(settingsRoutes(deps), { prefix: "/api/v1" });

  return app;
}
