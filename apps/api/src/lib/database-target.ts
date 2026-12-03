/**
 * Keeps local work on the local database.
 *
 * Outside production (local `npm run dev`, seeds, migrations, tests) the API
 * may only use a PostgreSQL server on this machine. A staging or production
 * URL in the wrong file is refused instead of being used silently.
 *
 * Messages name the host and database only, never the user or password.
 */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export type DatabaseTarget = { host: string; port: string; database: string; local: boolean };

export function describeDatabase(url: string): DatabaseTarget | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") return null;
  // libpq/pg let ?host= override the URL host (e.g. a remote host or socket).
  const host = (parsed.searchParams.get("host") ?? parsed.hostname).toLowerCase();
  return {
    host: host || "(none)",
    port: parsed.port || "5432",
    database: decodeURIComponent(parsed.pathname.replace(/^\//, "")) || "(default)",
    local: LOCAL_HOSTS.has(host) || host.endsWith(".localhost"),
  };
}

/** "localhost:54329/proxi_dev": safe to print (no credentials). */
export function databaseLabel(url: string): string {
  const t = describeDatabase(url);
  return t ? `${t.host}:${t.port}/${t.database}` : "(not a PostgreSQL URL)";
}

export function assertLocalDatabase(url: string | undefined, variable = "DATABASE_URL"): void {
  if (!url) throw new Error(`${variable} is not set. For local development use the local database, e.g. postgresql://postgres@localhost:54329/proxi_dev (see README › Local development).`);
  const target = describeDatabase(url);
  if (!target) throw new Error(`${variable} is not a PostgreSQL URL.`);
  if (!target.local) {
    throw new Error(
      `${variable} points at ${target.host}, which is not on this machine. Local development, seeds, migrations and tests ` +
        `only run against a local database. To target staging on purpose, use the explicit staging commands (README › Environments).`,
    );
  }
}

export function assertRemoteDatabase(url: string | undefined, variable = "DATABASE_URL"): void {
  if (!url) throw new Error(`${variable} is not set.`);
  const target = describeDatabase(url);
  if (!target) throw new Error(`${variable} is not a PostgreSQL URL.`);
  if (target.local) throw new Error(`${variable} points at this machine (${target.host}); expected the remote environment's database.`);
}
