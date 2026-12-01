import { execSync } from "node:child_process";
import { rmSync } from "node:fs";

export default function setup() {
  rmSync(new URL("../prisma/test.db", import.meta.url), { force: true });
  execSync("npx prisma db push --skip-generate", {
    cwd: new URL("..", import.meta.url),
    env: { ...process.env, DATABASE_URL: "file:./test.db" },
    stdio: "ignore",
  });
}
