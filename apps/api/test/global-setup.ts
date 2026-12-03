import { execSync } from "node:child_process";

export default function setup() {
  const testDatabaseUrl = process.env.TEST_DATABASE_URL;
  if (!testDatabaseUrl) {
    throw new Error("TEST_DATABASE_URL must point to a dedicated Supabase test project.");
  }

  execSync("npx prisma db push --skip-generate", {
    cwd: new URL("..", import.meta.url),
    env: { ...process.env, DATABASE_URL: testDatabaseUrl },
    stdio: "ignore",
  });
}
