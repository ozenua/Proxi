#!/usr/bin/env node
/**
 * Local PostgreSQL for everyday development, using the PostgreSQL already
 * installed on this machine (Homebrew `postgresql@17`/`@16`/`@15`, or any
 * `pg_ctl` on PATH; override with PG_BIN=/path/to/bin). No Docker needed.
 *
 *   node scripts/local-db.mjs start | stop | status | reset
 *
 * - Data lives in .local/postgres inside this repo (git-ignored).
 * - Listens on 127.0.0.1:54329 only, so it never clashes with a system
 *   PostgreSQL on 5432 and isn't reachable from the network.
 * - Two databases: proxi_dev (the app) and proxi_test (automated tests).
 * - Local-only trust authentication: no password to manage or leak.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = path.join(ROOT, ".local", "postgres");
const LOG = path.join(ROOT, ".local", "postgres.log");
const PORT = 54329;
const DATABASES = ["proxi_dev", "proxi_test"];

function findBin() {
  const candidates = [
    process.env.PG_BIN,
    "/opt/homebrew/opt/postgresql@17/bin",
    "/opt/homebrew/opt/postgresql@16/bin",
    "/opt/homebrew/opt/postgresql@15/bin",
    "/usr/local/opt/postgresql@17/bin",
    "/usr/local/opt/postgresql@16/bin",
    "/usr/local/opt/postgresql@15/bin",
  ].filter(Boolean);
  for (const dir of candidates) if (existsSync(path.join(dir, "pg_ctl"))) return dir;
  const which = spawnSync("sh", ["-c", "command -v pg_ctl"], { encoding: "utf8" });
  if (which.status === 0 && which.stdout.trim()) return path.dirname(which.stdout.trim());
  console.error("PostgreSQL isn't installed. Install it with:  brew install postgresql@17\n(or set PG_BIN to the folder containing pg_ctl).");
  process.exit(1);
}

const BIN = findBin();
const tool = (name) => path.join(BIN, name);
// A fixed C locale avoids initdb failures from unusual shell locale settings.
const env = { ...process.env, LC_ALL: "C", LANG: "C" };
const run = (name, args, opts = {}) => execFileSync(tool(name), args, { env, stdio: "inherit", ...opts });

function running() {
  if (!existsSync(DATA)) return false;
  return spawnSync(tool("pg_ctl"), ["-D", DATA, "status"], { env, stdio: "ignore" }).status === 0;
}

function init() {
  mkdirSync(path.dirname(DATA), { recursive: true });
  console.log(`Creating a local PostgreSQL cluster in ${path.relative(ROOT, DATA)} …`);
  run("initdb", ["-D", DATA, "-U", "postgres", "--auth=trust", "--encoding=UTF8", "--locale=C"], { stdio: "ignore" });
  // Accept only connections from this machine.
  writeFileSync(path.join(DATA, "pg_hba.conf"), "host all all 127.0.0.1/32 trust\nhost all all ::1/128 trust\n");
}

function start() {
  if (!existsSync(DATA)) init();
  if (running()) {
    console.log(`Local PostgreSQL is already running on localhost:${PORT}.`);
  } else {
    run("pg_ctl", ["-D", DATA, "-l", LOG, "-w", "-o", `-p ${PORT} -c listen_addresses=localhost -c unix_socket_directories=''`, "start"], { stdio: "ignore" });
    console.log(`Local PostgreSQL started on localhost:${PORT}.`);
  }
  for (const db of DATABASES) {
    const exists = execFileSync(tool("psql"), ["-h", "localhost", "-p", String(PORT), "-U", "postgres", "-d", "postgres", "-tAc", `SELECT 1 FROM pg_database WHERE datname='${db}'`], { env, encoding: "utf8" }).trim();
    if (!exists) {
      run("createdb", ["-h", "localhost", "-p", String(PORT), "-U", "postgres", db]);
      console.log(`Created database ${db}.`);
    }
  }
}

function stop() {
  if (!running()) return console.log("Local PostgreSQL is not running.");
  run("pg_ctl", ["-D", DATA, "-m", "fast", "-w", "stop"], { stdio: "ignore" });
  console.log("Local PostgreSQL stopped.");
}

function status() {
  if (!existsSync(DATA)) return console.log("No local database yet. Run: npm run db:local:start");
  console.log(running() ? `Running on localhost:${PORT} (databases: ${DATABASES.join(", ")}).` : "Stopped. Run: npm run db:local:start");
}

function reset() {
  stop();
  // Only ever delete the cluster folder inside this repo.
  if (!DATA.startsWith(path.join(ROOT, ".local") + path.sep)) throw new Error("Refusing to delete outside .local/");
  rmSync(DATA, { recursive: true, force: true });
  console.log("Local database deleted.");
  start();
}

const command = process.argv[2];
const commands = { start, stop, status, reset };
if (!commands[command]) {
  console.error("Usage: node scripts/local-db.mjs start | stop | status | reset");
  process.exit(1);
}
console.log(`Using PostgreSQL from ${BIN}`);
commands[command]();
