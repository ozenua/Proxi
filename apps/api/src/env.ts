import { z } from "zod";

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
  })
  .refine((env) => !env.RESEND_API_KEY || Boolean(env.MAIL_FROM), {
    path: ["MAIL_FROM"],
    message: "MAIL_FROM is required when RESEND_API_KEY is configured.",
  });

export type Env = z.infer<typeof schema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    throw new Error(`Invalid environment: ${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}
