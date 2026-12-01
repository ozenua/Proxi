import type { Business } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Deps } from "../app.js";
import { requireUser } from "../auth/session.js";
import { audit } from "../lib/audit.js";
import { AppError } from "../lib/errors.js";
import { ok, parse } from "../lib/http.js";
import { BUSINESS_CATEGORIES, CURRENCIES, DATE_FORMATS, isTimeZone, LOGO, sniffImage } from "./options.js";

/**
 * Onboarding "Complete setup" (Figma Section 1): business profile, brand
 * identity, workspace preferences, then finish or skip. Every step is
 * optional — the workspace works without it — so each save is independent.
 */
export function workspaceRoutes({ db }: Deps) {
  return async function (app: FastifyInstance) {
    app.addHook("preHandler", requireUser(db));

    // Raw image bodies for the logo upload, scoped to this plugin only.
    app.addContentTypeParser([...LOGO.TYPES], { parseAs: "buffer", bodyLimit: LOGO.MAX_BYTES }, (_req, body, done) =>
      done(null, body),
    );

    const loadBusiness = (businessId: string) => db.business.findUniqueOrThrow({ where: { id: businessId } });

    app.get("/setup", async (request) => {
      return ok(request, setupView(await loadBusiness(request.user!.businessId)));
    });

    app.put("/setup/business-profile", async (request) => {
      const body = parse(
        z.object({
          category: z.enum(BUSINESS_CATEGORIES, { error: "Choose a business category." }),
          description: z
            .string({ error: "Tell customers what your business does." })
            .trim()
            .min(1, { error: "Tell customers what your business does." })
            .max(500, { error: "Keep the description under 500 characters." }),
          phone: phoneField,
          website: websiteField,
        }),
        request.body,
      );
      const business = await db.business.update({
        where: { id: request.user!.businessId },
        data: { ...body, businessProfileDoneAt: new Date() },
      });
      await stepAudit(request.user!, "workspace.setup.business_profile_saved");
      return ok(request, setupView(business));
    });

    app.put("/setup/brand-identity", async (request) => {
      const body = parse(
        z.object({
          display_name: z
            .string({ error: "Enter the name customers will see." })
            .trim()
            .min(1, { error: "Enter the name customers will see." })
            .max(80, { error: "Keep the display name under 80 characters." }),
          brand_color: z
            .union([z.literal(""), z.null(), z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, { error: "Use a hex colour like #111111." })])
            .optional()
            .transform((v) => (v ? v.toUpperCase() : null)),
        }),
        request.body,
      );
      const business = await db.business.update({
        where: { id: request.user!.businessId },
        data: { displayName: body.display_name, brandColor: body.brand_color, brandIdentityDoneAt: new Date() },
      });
      await stepAudit(request.user!, "workspace.setup.brand_identity_saved");
      return ok(request, setupView(business));
    });

    app.put("/setup/preferences", async (request) => {
      const body = parse(
        z.object({
          currency: z.enum(CURRENCIES, { error: "Choose a currency." }),
          time_zone: z.string({ error: "Choose a time zone." }).refine(isTimeZone, { error: "Choose a time zone." }),
          date_format: z.enum(DATE_FORMATS, { error: "Choose a date format." }),
        }),
        request.body,
      );
      const business = await db.business.update({
        where: { id: request.user!.businessId },
        data: { currency: body.currency, timeZone: body.time_zone, dateFormat: body.date_format, preferencesDoneAt: new Date() },
      });
      await stepAudit(request.user!, "workspace.setup.preferences_saved");
      return ok(request, setupView(business));
    });

    /** Leave the setup flow: "completed" from Ready to go, "skipped" from the skip dialog. */
    app.post("/setup/finish", async (request) => {
      const { outcome } = parse(z.object({ outcome: z.enum(["completed", "skipped"]) }), request.body);
      const business = await db.business.update({
        where: { id: request.user!.businessId },
        data: { setupStatus: outcome, setupFinishedAt: new Date() },
      });
      await stepAudit(request.user!, `workspace.setup.${outcome}`);
      return ok(request, setupView(business));
    });

    // ── Logo ────────────────────────────────────────────────────────────────

    app.put("/logo", async (request) => {
      const body = request.body;
      if (!Buffer.isBuffer(body) || body.length === 0) {
        throw new AppError("UNSUPPORTED_FILE_TYPE", "Upload a PNG, JPG or WebP image.");
      }
      const mime = sniffImage(body);
      if (!mime) throw new AppError("UNSUPPORTED_FILE_TYPE", "Upload a PNG, JPG or WebP image.");

      const business = await db.business.update({
        where: { id: request.user!.businessId },
        data: {
          logo: new Uint8Array(body),
          logoMime: mime,
          logoName: fileName(request.headers["x-file-name"]),
          logoSize: body.length,
          logoUpdatedAt: new Date(),
        },
      });
      await stepAudit(request.user!, "workspace.logo_uploaded", { size: body.length, mime });
      return ok(request, setupView(business));
    });

    app.delete("/logo", async (request) => {
      const business = await db.business.update({
        where: { id: request.user!.businessId },
        data: { logo: null, logoMime: null, logoName: null, logoSize: null, logoUpdatedAt: new Date() },
      });
      await stepAudit(request.user!, "workspace.logo_removed");
      return ok(request, setupView(business));
    });

    app.get("/logo", async (request, reply) => {
      const business = await db.business.findUniqueOrThrow({
        where: { id: request.user!.businessId },
        select: { logo: true, logoMime: true },
      });
      if (!business.logo || !business.logoMime) throw new AppError("RESOURCE_NOT_FOUND", "No logo uploaded.");
      reply
        .header("Content-Type", business.logoMime)
        .header("Content-Disposition", "inline")
        .header("Content-Security-Policy", "default-src 'none'; sandbox");
      return reply.send(Buffer.from(business.logo));
    });

    function stepAudit(user: { userId: string; businessId: string }, eventType: string, metadata?: Record<string, unknown>) {
      return audit(db, { eventType, actorType: "user", actorId: user.userId, businessId: user.businessId, entityType: "Business", entityId: user.businessId, metadata });
    }
  };
}

const phoneField = z
  .string({ error: "Enter a phone number." })
  .trim()
  .transform((v) => v.replace(/\s+/g, " "))
  .refine((v) => v.length > 0, { error: "Enter a phone number." })
  .refine((v) => /^\+?[0-9][0-9 ()-]{5,22}$/.test(v) && v.replace(/\D/g, "").length >= 7, {
    error: "Enter a valid phone number, including the country code.",
  });

const websiteField = z
  .union([z.string(), z.null()])
  .optional()
  .transform((raw, ctx) => {
    const v = raw?.trim();
    if (!v) return null;
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `https://${v}`;
    try {
      const url = new URL(withScheme);
      if ((url.protocol === "https:" || url.protocol === "http:") && url.hostname.includes(".") && withScheme.length <= 200) {
        return url.toString();
      }
    } catch {
      /* fall through */
    }
    ctx.addIssue({ code: "custom", message: "Enter a valid website address, like ozstudio.co." });
    return z.NEVER;
  });

function fileName(header: string | string[] | undefined) {
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) return "logo";
  let name = raw;
  try {
    name = decodeURIComponent(raw);
  } catch {
    /* keep raw */
  }
  // Display only: strip path parts and control characters.
  return name.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 120) || "logo";
}

export function setupView(b: Business) {
  return {
    status: b.setupStatus,
    steps: {
      business_profile: b.businessProfileDoneAt !== null,
      brand_identity: b.brandIdentityDoneAt !== null,
      preferences: b.preferencesDoneAt !== null,
    },
    business: {
      name: b.name,
      category: b.category,
      description: b.description,
      phone: b.phone,
      website: b.website,
      display_name: b.displayName,
      brand_color: b.brandColor,
      logo:
        b.logoMime && b.logoUpdatedAt
          ? { name: b.logoName, size: b.logoSize, type: b.logoMime, url: `/api/v1/workspace/logo?v=${b.logoUpdatedAt.getTime()}` }
          : null,
      currency: b.currency,
      time_zone: b.timeZone,
      date_format: b.dateFormat,
    },
  };
}
