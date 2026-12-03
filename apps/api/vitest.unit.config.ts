import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["test/mailer.test.ts", "test/storage.test.ts", "test/database.test.ts", "test/environment.test.ts"],
    env: {
      DATABASE_URL: "postgresql://nobody@127.0.0.1:1/none",
      WEB_ORIGIN: "http://localhost:3000",
    },
  },
});
