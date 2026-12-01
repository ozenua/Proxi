import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { AppError } from "./errors.js";

/** Standard success envelope (PRD §17). */
export function ok<T>(request: FastifyRequest, data: T) {
  return { data, meta: { request_id: request.id } };
}

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input ?? {});
  if (!result.success) {
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join(".") || "_";
      fields[key] ??= issue.message;
    }
    throw new AppError("VALIDATION_ERROR", "Some fields need attention.", { fields });
  }
  return result.data;
}

export const emailField = z
  .string({ error: "Enter your email address." })
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: "Enter a valid email address." }));

export function retryAfterSeconds(until: Date, now = Date.now()) {
  return Math.max(1, Math.ceil((until.getTime() - now) / 1000));
}

export type Reply = FastifyReply;
