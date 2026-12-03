import { defineConfig } from "vitest/config";
import { assertLocalDatabase } from "./src/lib/database-target.js";

// Integration tests wipe tables between cases. Refuse to run against the same
// database the app uses (DATABASE_URL from .env, e.g. staging).
if (process.env.TEST_DATABASE_URL && process.env.TEST_DATABASE_URL === process.env.DATABASE_URL) {
  throw new Error("TEST_DATABASE_URL is the same as DATABASE_URL. Point tests at a separate, disposable database.");
}
// Tests wipe tables: only ever run them against a database on this machine (or CI's container).
if (process.env.TEST_DATABASE_URL) assertLocalDatabase(process.env.TEST_DATABASE_URL, "TEST_DATABASE_URL");

export default defineConfig({
  test: {
    environment: "node",
    fileParallelism: false,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
      WEB_ORIGIN: "http://localhost:3000",
    },
    globalSetup: ["./test/global-setup.ts"],
  },
});
