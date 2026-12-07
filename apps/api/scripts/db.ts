/**
 * Runs Prisma migrations, status and the seed against an explicit target.
 *
 *   tsx --env-file-if-exists=.env   scripts/db.ts <migrate|migrate-dev|status|seed>
 *   tsx --env-file=.env.staging     scripts/db.ts <migrate|status> --target staging --confirm-staging
 *   Other arguments are passed to Prisma, e.g. `migrate-dev --name add_x --create-only`.
 *
 * - Default target is local: DATABASE_URL must be on this machine.
 * - Staging needs its own env file, --target staging and --confirm-staging.
 *   Seeding and `migrate dev` (which can reset a database) never run on staging.
 * - Prints only host:port/database, never credentials.
 */
import { spawnSync } from "node:child_process";
import { assertLocalDatabase, assertRemoteDatabase, databaseLabel } from "../src/lib/database-target.js";

const [command, ...flags] = process.argv.slice(2);
const target = flags.includes("--target") ? flags[flags.indexOf("--target") + 1] : "local";
// Everything except our own flags goes to the underlying command.
const passThrough = flags.filter((f, i) => f !== "--confirm-staging" && f !== "--target" && flags[i - 1] !== "--target");
const url = process.env.DATABASE_URL;

const commands: Record<string, { args: string[]; staging: boolean }> = {
  migrate: { args: ["prisma", "migrate", "deploy"], staging: true },
  "migrate-dev": { args: ["prisma", "migrate", "dev"], staging: false },
  status: { args: ["prisma", "migrate", "status"], staging: true },
  seed: { args: ["tsx", "prisma/seed.ts"], staging: false },
};

function fail(message: string): never {
  console.error(`✘ ${message}`);
  process.exit(1);
}

const spec = commands[command ?? ""];
if (!spec) fail(`Usage: scripts/db.ts <${Object.keys(commands).join("|")}> [--target local|staging --confirm-staging]`);

try {
  if (target === "local") {
    assertLocalDatabase(url);
  } else if (target === "staging") {
    if (!spec.staging) fail(`"${command}" never runs against staging.`);
    assertRemoteDatabase(url);
    if (!flags.includes("--confirm-staging")) fail(`This targets STAGING (${databaseLabel(url!)}). Re-run with --confirm-staging to proceed.`);
  } else {
    fail(`Unknown target "${target}". Use local or staging.`);
  }
} catch (err) {
  fail((err as Error).message);
}

console.log(`→ ${command} on ${target.toUpperCase()} database ${databaseLabel(url!)}`);
const result = spawnSync("npx", [...spec.args, ...passThrough], { stdio: "inherit", env: process.env });
process.exit(result.status ?? 1);
