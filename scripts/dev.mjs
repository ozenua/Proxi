#!/usr/bin/env node
/**
 * Runs the API and web dev servers side by side (`npm run dev`).
 *
 * `npm run dev --workspaces` runs workspaces one after another, so the web
 * app never starts while the API's watcher is running. This starts both,
 * prefixes their output, checks the ports first, and stops both together.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import net from "node:net";

const APPS = [
  { name: "api", workspace: "@proxi/api", port: 4000, color: "\x1b[36m" },
  { name: "web", workspace: "@proxi/web", port: 3000, color: "\x1b[35m" },
];
const RESET = "\x1b[0m";
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

function portInUse(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: "127.0.0.1" });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}

// The API needs its local database; say how to start it instead of failing later.
// (The API itself refuses any database that isn't on this machine.)
const envFile = new URL("../apps/api/.env", import.meta.url);
if (!existsSync(envFile)) {
  console.error("apps/api/.env is missing. Create it from apps/api/.env.example (README › Local development).");
  process.exit(1);
}
const dbUrl = /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(envFile, "utf8"))?.[1];
let db;
try {
  db = new URL(dbUrl);
} catch {
  console.error("DATABASE_URL in apps/api/.env is missing or not a URL.");
  process.exit(1);
}
const dbHost = db.hostname.replace(/^\[|\]$/g, "");
if (["localhost", "127.0.0.1", "::1"].includes(dbHost)) {
  const up = await new Promise((resolve) => {
    const socket = net.connect({ port: Number(db.port || 5432), host: dbHost === "localhost" ? "127.0.0.1" : dbHost });
    socket.once("connect", () => (socket.destroy(), resolve(true)));
    socket.once("error", () => resolve(false));
  });
  if (!up) {
    console.error(`The local database isn't running on ${dbHost}:${db.port || 5432}. Start it with: npm run db:local:start`);
    process.exit(1);
  }
}

const busy = [];
for (const app of APPS) if (await portInUse(app.port)) busy.push(app);
if (busy.length) {
  for (const app of busy) {
    console.error(`Port ${app.port} (${app.name}) is already in use — is another \`npm run dev\` still running?`);
  }
  console.error(`Stop it first (Ctrl+C in its terminal), or find it with: lsof -nP -iTCP:${busy[0].port} -sTCP:LISTEN`);
  process.exit(1);
}

const children = APPS.map((app) => {
  const child = spawn(npm, ["run", "dev", "-w", app.workspace], {
    stdio: ["inherit", "pipe", "pipe"],
    env: { ...process.env, FORCE_COLOR: process.env.FORCE_COLOR ?? "1" },
  });
  const prefix = `${app.color}[${app.name}]${RESET} `;
  for (const stream of [child.stdout, child.stderr]) {
    let buffer = "";
    stream.on("data", (chunk) => {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) process.stdout.write(prefix + line + "\n");
    });
    stream.on("end", () => buffer && process.stdout.write(prefix + buffer + "\n"));
  }
  return { app, child };
});

let stopping = false;
function stopAll(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const { child } of children) if (child.exitCode === null) child.kill("SIGTERM");
  setTimeout(() => process.exit(code), 3000).unref();
}

for (const { app, child } of children) {
  child.on("exit", (code, signal) => {
    if (!stopping) {
      console.error(`${app.color}[${app.name}]${RESET} exited (${signal ?? `code ${code}`}); stopping the other server.`);
      stopAll(code ?? 1);
    } else if (children.every(({ child: c }) => c.exitCode !== null || c.signalCode !== null)) {
      process.exit(0);
    }
  });
}

process.on("SIGINT", () => stopAll(0));
process.on("SIGTERM", () => stopAll(0));
