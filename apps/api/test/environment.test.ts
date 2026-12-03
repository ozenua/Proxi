import { describe, expect, it } from "vitest";
import { loadEnv } from "../src/env.js";
import { assertLocalDatabase, assertRemoteDatabase, databaseLabel, describeDatabase } from "../src/lib/database-target.js";
import { consoleMailer, mailerFromEnv } from "../src/lib/mailer.js";

const REMOTE = "postgresql://postgres.ref:super-secret@aws-1-eu-west-1.pooler.supabase.com:5432/postgres";

describe("database target", () => {
  it("treats only this machine as local", () => {
    for (const url of ["postgresql://postgres@localhost:54329/proxi_dev", "postgres://u@127.0.0.1/x", "postgresql://u@[::1]:5432/x", "postgresql://u@db.localhost/x"]) {
      expect(describeDatabase(url)?.local, url).toBe(true);
    }
    for (const url of [REMOTE, "postgresql://u@db.example.com/x", "postgresql://u@10.0.0.5/x", "postgresql://u@localhost/x?host=db.example.com"]) {
      expect(describeDatabase(url)?.local, url).toBe(false);
    }
  });

  it("refuses remote databases without revealing credentials", () => {
    expect(() => assertLocalDatabase(REMOTE)).toThrow("points at aws-1-eu-west-1.pooler.supabase.com, which is not on this machine");
    try {
      assertLocalDatabase(REMOTE);
    } catch (e) {
      expect((e as Error).message).not.toContain("super-secret");
    }
    expect(() => assertLocalDatabase(undefined)).toThrow("is not set");
    expect(() => assertLocalDatabase("not a url")).toThrow("not a PostgreSQL URL");
    expect(databaseLabel(REMOTE)).toBe("aws-1-eu-west-1.pooler.supabase.com:5432/postgres");
    expect(() => assertRemoteDatabase("postgresql://u@localhost/x")).toThrow("points at this machine");
  });

  it("loadEnv refuses a remote database outside production only", () => {
    for (const NODE_ENV of [undefined, "development", "test"]) {
      expect(() => loadEnv({ DATABASE_URL: REMOTE, NODE_ENV })).toThrow("not on this machine");
    }
    expect(loadEnv({ DATABASE_URL: "postgresql://postgres@localhost:54329/proxi_dev" }).NODE_ENV).toBe("development");
    // Hosted environments (Render, the Worker) run with NODE_ENV=production.
    expect(loadEnv({ DATABASE_URL: REMOTE, NODE_ENV: "production" }).NODE_ENV).toBe("production");
  });
});

describe("development email", () => {
  it("prints instead of sending outside production unless explicitly enabled", () => {
    expect(mailerFromEnv({ RESEND_API_KEY: "re_test", MAIL_FROM: "a@b.c", NODE_ENV: "development" })).toBe(consoleMailer);
    expect(mailerFromEnv({ RESEND_API_KEY: "re_test", MAIL_FROM: "a@b.c", NODE_ENV: "development", SEND_REAL_EMAIL: true })).not.toBe(consoleMailer);
    expect(mailerFromEnv({ RESEND_API_KEY: "re_test", MAIL_FROM: "a@b.c", NODE_ENV: "production" })).not.toBe(consoleMailer);
  });
});
