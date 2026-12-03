import { z } from "zod";
import { assertLocalDatabase } from "./lib/database-target.js";

const schema = z
  .object({
    DATABASE_URL: z.string().min(1),
    PORT: z.coerce.number().int().positive().default(4000),
    WEB_ORIGIN: z.string().url().default("http://localhost:3000"),
    COOKIE_SECURE: z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),
    CUSTOMER_LINK_EXPIRY_DAYS: z
      .string()
      .optional()
      .transform((v) => (v ? Number(v) : null))
      .pipe(z.number().int().positive().nullable()),
    /** Where uploaded files are kept in development (object storage later). */
    STORAGE_DIR: z.string().default(".storage"),
    /** Resend API key. Leave empty locally to print emails to the console. */
    RESEND_API_KEY: z.string().optional().transform((v) => v?.trim() || null),
    /** Sender address; required only when Resend is configured. */
    MAIL_FROM: z.string().optional().transform((v) => v?.trim() || undefined),
    NODE_ENV: z.string().default("development"),
    /**
     * Outside production, email is printed to the console even when a Resend
     * key is present. Set to "true" only to test real delivery on purpose.
     */
    SEND_REAL_EMAIL: z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),
    /**
     * PEM file of the CA that signs the database server's certificate (for
     * Supabase: the "Supabase Root 2021 CA", shipped in certs/). When set, the
     * Node server connects with TLS and verifies the certificate and hostname.
     * Required in production.
     */
    DATABASE_CA_CERT_FILE: z.string().optional().transform((v) => v?.trim() || null),
    /** Cloudflare R2 over its S3-compatible API (Node server). All four or none. */
    R2_ACCOUNT_ID: z.string().optional().transform((v) => v?.trim() || null),
    R2_BUCKET: z.string().optional().transform((v) => v?.trim() || null),
    R2_ACCESS_KEY_ID: z.string().optional().transform((v) => v?.trim() || null),
    R2_SECRET_ACCESS_KEY: z.string().optional().transform((v) => v?.trim() || null),
  })
  .refine((env) => !env.RESEND_API_KEY || Boolean(env.MAIL_FROM), {
    path: ["MAIL_FROM"],
    message: "MAIL_FROM is required when RESEND_API_KEY is configured.",
  })
  .refine(
    (env) => {
      const set = [env.R2_ACCOUNT_ID, env.R2_BUCKET, env.R2_ACCESS_KEY_ID, env.R2_SECRET_ACCESS_KEY].filter(Boolean).length;
      return set === 0 || set === 4;
    },
    { path: ["R2_ACCOUNT_ID"], message: "Set all of R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY, or none." },
  );

export type Env = z.infer<typeof schema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    throw new Error(`Invalid environment: ${z.prettifyError(parsed.error)}`);
  }
  // Anything that isn't production (local dev, tests, scripts) must use a
  // database on this machine; never fall back to staging or production.
  if (parsed.data.NODE_ENV !== "production") assertLocalDatabase(parsed.data.DATABASE_URL);
  return parsed.data;
}
