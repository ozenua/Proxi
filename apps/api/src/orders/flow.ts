import type { Prisma } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Deps } from "../app.js";
import { requireUser } from "../auth/session.js";
import { audit } from "../lib/audit.js";
import { hashToken, randomToken } from "../lib/crypto.js";
import { AppError } from "../lib/errors.js";
import { ok, parse } from "../lib/http.js";
import { splitPhone } from "../lib/phone.js";
import type { Storage } from "../lib/storage.js";
import { sniffImage } from "../workspace/options.js";
import {
  CURRENCIES,
  FABRIC_SOURCES,
  FABRIC_STATUSES,
  GARMENT_CATEGORIES,
  MEASUREMENT_HARD_RANGE,
  MEASUREMENT_KEYS,
  ORDER_FILE,
  PAYMENT_METHODS,
  STAGE_STATUSES,
} from "./catalog.js";
import { ORDER_STEPS } from "./routes.js";

const FULL = {
  customer: true,
  garments: { orderBy: { position: "asc" } },
  files: { orderBy: { createdAt: "asc" } },
  stages: { orderBy: { position: "asc" } },
  payments: { orderBy: { receivedAt: "asc" } },
  measurementProfile: true,
} satisfies Prisma.OrderInclude;
type FullOrder = Prisma.OrderGetPayload<{ include: typeof FULL }>;

export const text = (max: number, msg?: string) =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((v) => v?.trim() || null)
    .pipe(z.string().max(max, { error: msg ?? `Keep this under ${max} characters.` }).nullable());

export const required = (label: string, max: number) =>
  z
    .string({ error: `Enter ${label}.` })
    .trim()
    .min(1, { error: `Enter ${label}.` })
    .max(max, { error: `Keep ${label} under ${max} characters.` });

/** ISO date (YYYY-MM-DD) or null. */
export const dateField = z
  .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Use a valid date." }), z.null()])
  .optional()
  .transform((v) => (v ? new Date(`${v}T00:00:00.000Z`) : null));

export const money = z.number({ error: "Enter an amount." }).int().min(0).max(1_000_000_000_000);

/**
 * Order creation steps 2–7 (Figma ORD-02 … ORD-07) and publishing.
 * Every route is scoped to the signed-in designer's business, and every
 * change to a draft is only possible while it's still a draft.
 */
export function orderFlowRoutes({ db, mailer, env, storage }: Deps & { storage: Storage }) {
  return async function (app: FastifyInstance) {
    app.addHook("preHandler", requireUser(db));
    app.addContentTypeParser([...ORDER_FILE.TYPES], { parseAs: "buffer", bodyLimit: ORDER_FILE.MAX_BYTES }, (_req, body, done) =>
      done(null, body),
    );

    async function loadOrder(request: FastifyRequest, { draftOnly = true } = {}) {
      const { orderId } = parse(z.object({ orderId: z.string().min(1).max(64) }), request.params);
      const order = await db.order.findFirst({ where: { id: orderId, businessId: request.user!.businessId }, include: FULL });
      if (!order) throw new AppError("RESOURCE_NOT_FOUND", "Order not found.");
      if (draftOnly && order.status !== "draft") throw new AppError("CONFLICT", "This order has already been published.");
      return order;
    }

    async function respond(request: FastifyRequest, orderId: string) {
      const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: FULL });
      const latest = await db.measurementProfile.findFirst({ where: { customerId: order.customerId }, orderBy: { version: "desc" } });
      return ok(request, draftView(order, latest));
    }

    const bump = (order: { stepsDone: number }, step: number) => Math.max(order.stepsDone, step);

    app.get("/orders/:orderId/draft", async (request) => {
      const order = await loadOrder(request);
      return respond(request, order.id);
    });

    // ── Step 2: order details & garments ─────────────────────────────────
    app.put("/orders/:orderId/draft/details", async (request) => {
      const order = await loadOrder(request);
      const body = parse(
        z.object({
          title: required("an order name", 120),
          reference: z
            .string({ error: "Enter an order reference." })
            .trim()
            .toUpperCase()
            .regex(/^[A-Z0-9][A-Z0-9-]{2,19}$/, { error: "Use 3–20 letters, numbers or dashes, e.g. ORD-0001." }),
          occasion: text(60),
          garments: z
            .array(
              z.object({
                id: z.string().max(64).nullish(),
                name: required("a garment name", 80),
                category: z.enum(Object.keys(GARMENT_CATEGORIES) as [string, ...string[]], { error: "Choose a category." }),
                type: required("a garment type", 60),
                quantity: z.number({ error: "Enter a quantity." }).int().min(1, { error: "Quantity must be at least 1." }).max(999),
                price: money.nullish(),
                description: text(1000),
              }),
            )
            .min(1, { error: "Add at least one garment." })
            .max(20, { error: "Keep an order to 20 garments or fewer." }),
        }),
        request.body,
      );

      const clash = await db.order.findFirst({
        where: { businessId: order.businessId, reference: body.reference, id: { not: order.id } },
        select: { id: true },
      });
      if (clash) {
        throw new AppError("VALIDATION_ERROR", "Some fields need attention.", { fields: { reference: "Another order already uses this reference." } });
      }

      const keepIds = new Set(order.garments.map((g) => g.id));
      await db.$transaction(async (tx) => {
        const incoming = body.garments.filter((g) => g.id && keepIds.has(g.id)).map((g) => g.id!);
        await tx.garment.deleteMany({ where: { orderId: order.id, id: { notIn: incoming } } });
        for (const [position, g] of body.garments.entries()) {
          const data = { position, name: g.name, category: g.category, type: g.type, quantity: g.quantity, price: g.price ?? null, description: g.description };
          if (g.id && keepIds.has(g.id)) await tx.garment.update({ where: { id: g.id }, data });
          else await tx.garment.create({ data: { ...data, orderId: order.id } });
        }
        await tx.order.update({
          where: { id: order.id },
          data: { title: body.title, reference: body.reference, occasion: body.occasion, stepsDone: bump(order, 2) },
        });
      });
      return respond(request, order.id);
    });

    // ── Step 3: measurements ─────────────────────────────────────────────
    app.put("/orders/:orderId/draft/measurements", async (request) => {
      const order = await loadOrder(request);
      const body = parse(
        z.object({
          mode: z.enum(["now", "existing", "later"], { error: "Choose how to add measurements." }),
          values: z
            .record(z.string(), z.number().min(MEASUREMENT_HARD_RANGE.min, { error: "Measurements must be above zero." }).max(MEASUREMENT_HARD_RANGE.max, { error: "One of the measurements is far too large — check the unit (in/cm)." }))
            .optional()
            .refine((v) => !v || Object.keys(v).every((k) => MEASUREMENT_KEYS.includes(k)), { error: "Unknown measurement." }),
          unit: z.enum(["in", "cm"]).default("in"),
          notes: text(1000),
          profile_id: z.string().max(64).nullish(),
          visible: z.boolean().default(false),
        }),
        request.body,
      );

      let profileId: string | null = null;
      if (body.mode === "now") {
        const values = body.values ?? {};
        if (Object.keys(values).length === 0) {
          throw new AppError("VALIDATION_ERROR", "Some fields need attention.", { fields: { values: "Record at least one measurement, or choose “Add later”." } });
        }
        const latest = await db.measurementProfile.findFirst({ where: { customerId: order.customerId }, orderBy: { version: "desc" } });
        // Re-saving the same draft edits its own version instead of piling up new ones.
        const own = order.measurementProfile && order.measurementProfile.id === latest?.id && order.measurementMode === "now";
        const profile = own
          ? await db.measurementProfile.update({ where: { id: latest!.id }, data: { values: JSON.stringify(values), unit: body.unit, notes: body.notes } })
          : await db.measurementProfile.create({
              data: { customerId: order.customerId, version: (latest?.version ?? 0) + 1, values: JSON.stringify(values), unit: body.unit, notes: body.notes },
            });
        profileId = profile.id;
      } else if (body.mode === "existing") {
        const profile = body.profile_id
          ? await db.measurementProfile.findFirst({ where: { id: body.profile_id, customerId: order.customerId } })
          : null;
        if (!profile) throw new AppError("VALIDATION_ERROR", "Some fields need attention.", { fields: { profile_id: "Choose one of this customer’s saved profiles." } });
        profileId = profile.id;
      }

      await db.order.update({
        where: { id: order.id },
        data: { measurementMode: body.mode, measurementProfileId: profileId, measurementsVisible: body.visible, stepsDone: bump(order, 3) },
      });
      return respond(request, order.id);
    });

    // ── Step 4: design references & fabric ───────────────────────────────
    app.post("/orders/:orderId/files", async (request) => {
      const order = await loadOrder(request);
      const query = parse(z.object({ garment_id: z.string().max(64).optional(), title: z.string().max(120).optional() }), request.query);
      const { bytes, mime } = readUpload(request.body);
      if (query.garment_id && !order.garments.some((g) => g.id === query.garment_id)) {
        throw new AppError("VALIDATION_ERROR", "That garment isn’t part of this order.");
      }
      if (order.files.length >= 60) throw new AppError("CONFLICT", "This order already has the maximum of 60 files.");

      const fileName = cleanName(request.headers["x-file-name"]);
      const key = await storage.put(`orders/${order.id}`, bytes);
      const file = await db.orderFile.create({
        data: {
          orderId: order.id,
          garmentId: query.garment_id ?? null,
          kind: mime === "application/pdf" ? "document" : "image",
          title: (query.title?.trim() || fileName.replace(/\.[a-z0-9]+$/i, "")).slice(0, 120),
          fileName,
          mime,
          size: bytes.length,
          storageKey: key,
          versions: { create: { version: 1, fileName, mime, size: bytes.length, storageKey: key } },
        },
      });
      return ok(request, { file: fileView(order.id, file) });
    });

    app.patch("/orders/:orderId/files/:fileId", async (request) => {
      const order = await loadOrder(request);
      const file = ownedFile(order, request);
      const body = parse(
        z.object({
          title: required("a title", 120).optional(),
          description: text(1000),
          visibility: z.enum(["customer", "business"]).optional(),
          approval_requested: z.boolean().optional(),
          garment_id: z.string().max(64).nullish(),
        }),
        request.body,
      );
      if (body.garment_id && !order.garments.some((g) => g.id === body.garment_id)) {
        throw new AppError("VALIDATION_ERROR", "That garment isn’t part of this order.");
      }
      const visibility = body.visibility ?? file.visibility;
      const updated = await db.orderFile.update({
        where: { id: file.id },
        data: {
          title: body.title,
          description: body.description === undefined ? undefined : body.description,
          visibility,
          garmentId: body.garment_id === undefined ? undefined : body.garment_id,
          // A business-only file can't ask the customer for approval.
          approvalRequested: visibility === "business" ? false : (body.approval_requested ?? file.approvalRequested),
        },
      });
      return ok(request, { file: fileView(order.id, updated) });
    });

    /** Upload a new version; approval resets to the new version only. */
    app.put("/orders/:orderId/files/:fileId/content", async (request) => {
      const order = await loadOrder(request);
      const file = ownedFile(order, request);
      const { bytes, mime } = readUpload(request.body);
      const key = await storage.put(`orders/${order.id}`, bytes);
      const fileName = cleanName(request.headers["x-file-name"]);
      // Earlier versions (and their bytes) are kept as history.
      const updated = await db.orderFile.update({
        where: { id: file.id },
        data: {
          storageKey: key,
          mime,
          size: bytes.length,
          kind: mime === "application/pdf" ? "document" : "image",
          fileName,
          version: file.version + 1,
          approvalStatus: null,
          versions: { create: { version: file.version + 1, fileName, mime, size: bytes.length, storageKey: key } },
        },
      });
      return ok(request, { file: fileView(order.id, updated) });
    });

    app.delete("/orders/:orderId/files/:fileId", async (request) => {
      const order = await loadOrder(request);
      const file = ownedFile(order, request);
      await db.orderFile.delete({ where: { id: file.id } });
      await storage.delete(file.storageKey).catch(() => undefined);
      return ok(request, { deleted: true });
    });

    app.get("/orders/:orderId/files/:fileId/content", async (request, reply) => {
      const order = await loadOrder(request, { draftOnly: false });
      const file = ownedFile(order, request);
      const bytes = await storage.get(file.storageKey);
      if (!bytes) throw new AppError("RESOURCE_NOT_FOUND", "File not found.");
      reply
        .header("Content-Type", file.mime)
        .header("Content-Disposition", `inline; filename="${file.fileName.replace(/[^\w.-]/g, "_")}"`)
        .header("Content-Security-Policy", "default-src 'none'; sandbox");
      return reply.send(bytes);
    });

    app.put("/orders/:orderId/draft/fabric", async (request) => {
      const order = await loadOrder(request);
      const body = parse(
        z.object({
          fabric: z
            .object({
              source: z.enum(FABRIC_SOURCES, { error: "Choose where the fabric comes from." }),
              type: text(80),
              colour: text(60),
              pattern: text(60),
              quantity: text(40),
              status: z.enum(FABRIC_STATUSES).nullish(),
              notes: text(1000),
            })
            .nullable(),
        }),
        request.body,
      );
      const f = body.fabric;
      await db.order.update({
        where: { id: order.id },
        data: {
          fabricSource: f?.source ?? null,
          fabricType: f?.type ?? null,
          fabricColour: f?.colour ?? null,
          fabricPattern: f?.pattern ?? null,
          fabricQuantity: f?.quantity ?? null,
          fabricStatus: f?.status ?? null,
          fabricNotes: f?.notes ?? null,
          stepsDone: bump(order, 4),
        },
      });
      return respond(request, order.id);
    });

    // ── Step 5: production timeline ──────────────────────────────────────
    app.put("/orders/:orderId/draft/production", async (request) => {
      const order = await loadOrder(request);
      const body = parse(
        z
          .object({
            production_start: dateField,
            first_fitting: dateField,
            final_fitting: dateField,
            expected_completion: dateField,
            collection_date: dateField,
            stages: z
              .array(
                z.object({
                  name: required("a stage name", 80),
                  status: z.enum(STAGE_STATUSES).default("not_started"),
                  expected_date: dateField,
                  completed_at: dateField,
                  visible: z.boolean().default(true),
                  note: text(300),
                }),
              )
              .max(30, { error: "Keep it to 30 stages or fewer." }),
          })
          .superRefine((v, ctx) => {
            if (v.production_start && v.expected_completion && v.expected_completion < v.production_start) {
              ctx.addIssue({ code: "custom", path: ["expected_completion"], message: "Completion can’t be before production starts." });
            }
          }),
        request.body,
      );
      await db.$transaction([
        db.productionStage.deleteMany({ where: { orderId: order.id } }),
        ...body.stages.map((s, position) =>
          db.productionStage.create({
            data: {
              orderId: order.id,
              position,
              name: s.name,
              status: s.status,
              expectedDate: s.expected_date,
              completedAt: s.status === "completed" ? (s.completed_at ?? new Date()) : null,
              visible: s.visible,
              note: s.note,
            },
          }),
        ),
        db.order.update({
          where: { id: order.id },
          data: {
            productionStart: body.production_start,
            firstFitting: body.first_fitting,
            finalFitting: body.final_fitting,
            expectedCompletion: body.expected_completion,
            collectionDate: body.collection_date,
            stepsDone: bump(order, 5),
          },
        }),
      ]);
      return respond(request, order.id);
    });

    // ── Step 6: pricing & deposit ────────────────────────────────────────
    app.put("/orders/:orderId/draft/pricing", async (request) => {
      const order = await loadOrder(request);
      const body = parse(
        z.object({
          currency: z.enum(CURRENCIES),
          total: money.nullish(),
          deposit_required: money.nullish(),
          deposit_due: dateField,
          payments: z
            .array(
              z.object({
                amount: money.refine((v) => v > 0, { error: "Enter an amount above zero." }),
                received_at: z.string({ error: "Add the date this payment was received." }).regex(/^\d{4}-\d{2}-\d{2}$/, {
                  error: "Add the date this payment was received.",
                }),
                method: z.enum(PAYMENT_METHODS as [string, ...string[]], { error: "Choose how it was paid." }),
                note: text(300),
              }),
            )
            .max(50),
          confirm_overpayment: z.boolean().default(false),
        }),
        request.body,
      );
      const paid = body.payments.reduce((sum, p) => sum + p.amount, 0);
      const total = body.total ?? null;
      if (total !== null && body.deposit_required != null && body.deposit_required > total) {
        throw new AppError("VALIDATION_ERROR", "Some fields need attention.", { fields: { deposit_required: "The deposit can’t be more than the total." } });
      }
      const over = total !== null && paid > total;
      if (over && !body.confirm_overpayment) {
        throw new AppError("OVERPAYMENT_UNCONFIRMED", "Payment is more than the agreed price.", { overpaid_by: paid - total! });
      }
      let remainingTotal = total ?? Infinity;
      await db.$transaction([
        db.payment.deleteMany({ where: { orderId: order.id } }),
        ...body.payments.map((p) => {
          const kind = p.amount > remainingTotal ? "overpayment" : "payment";
          remainingTotal -= p.amount;
          return db.payment.create({
            data: { orderId: order.id, amount: p.amount, receivedAt: new Date(`${p.received_at}T00:00:00.000Z`), method: p.method, note: p.note, kind },
          });
        }),
        db.order.update({
          where: { id: order.id },
          data: { currency: body.currency, totalPrice: total, depositRequired: body.deposit_required ?? null, depositDueDate: body.deposit_due, stepsDone: bump(order, 6) },
        }),
      ]);
      return respond(request, order.id);
    });

    // ── Step 7: publish ──────────────────────────────────────────────────
    app.post("/orders/:orderId/publish", async (request) => {
      const order = await loadOrder(request);
      const body = parse(z.object({ email_link: z.boolean().default(false), send_approvals: z.boolean().default(true) }), request.body);

      const missing: Record<string, string> = {};
      if (!order.title) missing.details = "Add an order name.";
      if (order.garments.length === 0) missing.garments = "Add at least one garment.";
      if (Object.keys(missing).length) throw new AppError("VALIDATION_ERROR", "This order isn’t ready to publish yet.", { fields: missing });

      // Atomic: the order, approval requests and the secure link go live together.
      const token = randomToken();
      const expiresAt = env.CUSTOMER_LINK_EXPIRY_DAYS ? new Date(Date.now() + env.CUSTOMER_LINK_EXPIRY_DAYS * 86_400_000) : null;
      await db.$transaction([
        db.order.update({ where: { id: order.id }, data: { status: "active", publishedAt: new Date(), stepsDone: 7 } }),
        db.orderFile.updateMany({
          where: { orderId: order.id, approvalRequested: true, visibility: "customer" },
          data: { approvalStatus: body.send_approvals ? "awaiting" : null },
        }),
        db.customerAccessToken.create({ data: { tokenHash: hashToken(token), orderId: order.id, customerId: order.customerId, expiresAt } }),
      ]);
      const url = `${env.WEB_ORIGIN}/access#${token}`;

      await audit(db, {
        eventType: "order.published",
        actorType: "user",
        actorId: request.user!.userId,
        businessId: order.businessId,
        orderId: order.id,
        metadata: { emailed: body.email_link },
      });
      if (body.email_link) await sendInvitation(order.id, url, null);
      const published = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: FULL });
      // The raw URL is returned once; only its hash is stored.
      return ok(request, { order: publishedView(published), url });
    });

    app.get("/orders/:orderId/published", async (request) => {
      const order = await loadOrder(request, { draftOnly: false });
      if (order.status === "draft") throw new AppError("CONFLICT", "This order hasn’t been published yet.");
      return ok(request, { order: publishedView(order) });
    });

    /**
     * Email the customer their link. The client sends back the link it was
     * given at publish; we only send it if it's this order's active link.
     */
    app.post("/orders/:orderId/invitation", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request) => {
      const order = await loadOrder(request, { draftOnly: false });
      const body = parse(z.object({ token: z.string().min(16).max(256), message: text(1000) }), request.body);
      const access = await db.customerAccessToken.findFirst({ where: { orderId: order.id, tokenHash: hashToken(body.token), status: "active" } });
      if (!access) throw new AppError("CONFLICT", "This link is no longer active. Generate a new link first.");
      await sendInvitation(order.id, `${env.WEB_ORIGIN}/access#${body.token}`, body.message);
      const updated = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: FULL });
      return ok(request, { order: publishedView(updated) });
    });

    async function sendInvitation(orderId: string, url: string, message: string | null) {
      const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { customer: true, business: true, files: true } });
      try {
        await mailer.send({
          kind: "customer_invitation",
          to: order.customer.email,
          url,
          businessName: order.business.displayName || order.business.name,
          orderReference: order.reference,
          customerName: order.customer.firstName,
          orderTitle: order.title ?? order.reference,
          message,
          approvals: order.files.filter((f) => f.approvalStatus === "awaiting").length,
        });
        await db.order.update({ where: { id: orderId }, data: { invitationStatus: "sent", invitationSentAt: new Date() } });
      } catch (err) {
        console.error("invitation email failed", { orderId, err });
        await db.order.update({ where: { id: orderId }, data: { invitationStatus: "failed" } });
      }
    }
  };
}

export function readUpload(body: unknown) {
  if (!Buffer.isBuffer(body) || body.length === 0) throw new AppError("UNSUPPORTED_FILE_TYPE", "Upload a PNG, JPG, WebP or PDF file.");
  const mime = sniffImage(body) ?? (body.subarray(0, 5).toString("ascii") === "%PDF-" ? "application/pdf" : null);
  if (!mime) throw new AppError("UNSUPPORTED_FILE_TYPE", "Upload a PNG, JPG, WebP or PDF file.");
  return { bytes: body, mime };
}

function ownedFile(order: FullOrder, request: FastifyRequest) {
  const { fileId } = parse(z.object({ fileId: z.string().min(1).max(64) }), request.params);
  const file = order.files.find((f) => f.id === fileId);
  if (!file) throw new AppError("RESOURCE_NOT_FOUND", "File not found.");
  return file;
}

export function cleanName(header: string | string[] | undefined) {
  const raw = (Array.isArray(header) ? header[0] : header) ?? "upload";
  let name = raw;
  try {
    name = decodeURIComponent(raw);
  } catch {
    /* keep raw */
  }
  return name.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 120) || "upload";
}

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

function fileView(orderId: string, f: FullOrder["files"][number]) {
  return {
    id: f.id,
    kind: f.kind,
    title: f.title,
    description: f.description,
    visibility: f.visibility,
    file_name: f.fileName,
    mime: f.mime,
    size: f.size,
    version: f.version,
    garment_id: f.garmentId,
    approval_requested: f.approvalRequested,
    approval_status: f.approvalStatus,
    url: `/api/v1/orders/${orderId}/files/${f.id}/content?v=${f.version}`,
    updated_at: f.updatedAt.toISOString(),
  };
}

function profileView(p: { id: string; version: number; values: string; unit: string; notes: string | null; createdAt: Date } | null) {
  if (!p) return null;
  return { id: p.id, version: p.version, values: JSON.parse(p.values) as Record<string, number>, unit: p.unit, notes: p.notes, created_at: p.createdAt.toISOString() };
}

export function paymentSummary(o: Pick<FullOrder, "totalPrice" | "depositRequired" | "payments">) {
  const paid = o.payments.reduce((s, p) => s + p.amount, 0);
  const total = o.totalPrice;
  const status =
    total == null ? (paid > 0 ? "partially_paid" : "unpaid") : paid === 0 ? "unpaid" : paid < total ? "partially_paid" : paid === total ? "fully_paid" : "overpaid";
  return { total, deposit_required: o.depositRequired, paid, balance: total == null ? null : total - paid, status };
}

function draftView(o: FullOrder, latestProfile: FullOrder["measurementProfile"]) {
  return {
    id: o.id,
    reference: o.reference,
    title: o.title,
    occasion: o.occasion,
    status: o.status,
    steps_done: o.stepsDone,
    steps_total: ORDER_STEPS.length,
    updated_at: o.updatedAt.toISOString(),
    customer: {
      id: o.customer.id,
      first_name: o.customer.firstName,
      last_name: o.customer.lastName,
      email: o.customer.email,
      phone: splitPhone(o.customer.phone),
      whatsapp: splitPhone(o.customer.whatsapp),
      notes: o.customer.notes,
    },
    garments: o.garments.map((g) => ({
      id: g.id,
      name: g.name,
      category: g.category,
      type: g.type,
      quantity: g.quantity,
      price: g.price,
      description: g.description,
    })),
    measurements: {
      mode: o.measurementMode,
      visible: o.measurementsVisible,
      profile: profileView(o.measurementProfile),
      latest_profile: profileView(latestProfile),
    },
    files: o.files.map((f) => fileView(o.id, f)),
    fabric: o.fabricSource
      ? { source: o.fabricSource, type: o.fabricType, colour: o.fabricColour, pattern: o.fabricPattern, quantity: o.fabricQuantity, status: o.fabricStatus, notes: o.fabricNotes }
      : null,
    production: {
      production_start: iso(o.productionStart),
      first_fitting: iso(o.firstFitting),
      final_fitting: iso(o.finalFitting),
      expected_completion: iso(o.expectedCompletion),
      collection_date: iso(o.collectionDate),
      order_date: iso(o.createdAt),
      stages: o.stages.map((s) => ({
        id: s.id,
        name: s.name,
        status: s.status,
        expected_date: iso(s.expectedDate),
        completed_at: iso(s.completedAt),
        visible: s.visible,
        note: s.note,
      })),
    },
    pricing: {
      currency: o.currency,
      deposit_due: iso(o.depositDueDate),
      payments: o.payments.map((p) => ({ id: p.id, amount: p.amount, received_at: iso(p.receivedAt), method: p.method, kind: p.kind, note: p.note })),
      summary: paymentSummary(o),
    },
  };
}

function publishedView(o: FullOrder) {
  return {
    id: o.id,
    reference: o.reference,
    title: o.title,
    status: o.status,
    published_at: o.publishedAt?.toISOString() ?? null,
    customer: { id: o.customer.id, first_name: o.customer.firstName, last_name: o.customer.lastName, email: o.customer.email },
    garment_count: o.garments.length,
    awaiting_approval: o.files.filter((f) => f.approvalStatus === "awaiting").map((f) => ({ id: f.id, title: f.title, version: f.version })),
    invitation: { status: o.invitationStatus, sent_at: o.invitationSentAt?.toISOString() ?? null },
    cover: o.files.find((f) => f.kind === "image" && f.visibility === "customer") ? fileView(o.id, o.files.find((f) => f.kind === "image" && f.visibility === "customer")!) : null,
  };
}
