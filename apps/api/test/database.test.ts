import { afterAll, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { loadEnv } from "../src/env.js";
import { createPrismaClient } from "../src/lib/db.js";
import { memoryMailer } from "../src/lib/mailer.js";
import { memoryStorage } from "../src/lib/storage.js";

// Nothing listens on port 1, so every query fails to connect.
const unreachable = createPrismaClient("postgresql://nobody@127.0.0.1:1/none?connect_timeout=2");
afterAll(() => unreachable.$disconnect());

it("answers 503 DATABASE_UNAVAILABLE when the database can't be reached", async () => {
  const app = await buildApp({ db: unreachable, mailer: memoryMailer(), env: loadEnv({ ...process.env, NODE_ENV: "test" }), storage: memoryStorage() });
  const res = await app.inject({ method: "GET", url: "/api/v1/auth/me", headers: { cookie: "proxi_session=abc" } });
  expect(res.statusCode).toBe(503);
  expect(res.json().error.code).toBe("DATABASE_UNAVAILABLE");
  expect(res.body).not.toContain("127.0.0.1");
});

it("reports readiness per dependency without error details", async () => {
  const app = await buildApp({ db: unreachable, mailer: memoryMailer(), env: loadEnv({ ...process.env, NODE_ENV: "test" }), storage: memoryStorage() });
  const live = await app.inject({ method: "GET", url: "/api/v1/health" });
  expect(live.statusCode).toBe(200);
  const ready = await app.inject({ method: "GET", url: "/api/v1/health/ready" });
  expect(ready.statusCode).toBe(503);
  expect(ready.json().data).toEqual({ ok: false, database: "unavailable", storage: "ok" });
  expect(ready.body).not.toContain("127.0.0.1");
});
