import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

/**
 * `ca`: PEM of the CA that signs the database certificate. When given, the
 * connection uses TLS and verifies the certificate chain and hostname
 * (rejectUnauthorized). Without it, pg connects the way the URL says, which
 * for a plain Supabase URL means no TLS. The Worker path (Hyperdrive) passes
 * no CA: Hyperdrive handles the database connection itself.
 */
export function createPrismaClient(connectionString: string, options: { ca?: string | null; max?: number } = {}): PrismaClient {
  return new PrismaClient({
    adapter: new PrismaPg({
      connectionString,
      ...(options.ca ? { ssl: { ca: options.ca, rejectUnauthorized: true } } : {}),
      ...(options.max ? { max: options.max } : {}),
    }),
  });
}

export type Db = PrismaClient;
