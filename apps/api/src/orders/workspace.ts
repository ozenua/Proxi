import type { Order, Prisma } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Deps } from "../app.js";
import { cookieOptions, requireUser } from "../auth/session.js";
import { revokeOrderAccess } from "../customer-access/routes.js";
import { audit } from "../lib/audit.js";
import { AUTH, COOKIES } from "../lib/constants.js";
import { hashToken, randomToken } from "../lib/crypto.js";
import { AppError } from "../lib/errors.js";
import { ok, parse } from "../lib/http.js";
import { splitPhone } from "../lib/phone.js";
import type { Storage } from "../lib/storage.js";
import { productionProgress } from "../portal/routes.js";
import { CURRENCIES, GARMENT_CATEGORIES, MEASUREMENT_HARD_RANGE, MEASUREMENT_KEYS, ORDER_FILE, PAYMENT_METHODS, STAGE_STATUSES } from "./catalog.js";
import { cleanName, dateField, money, paymentSummary, readUpload, required, text } from "./flow.js";
import { eventView } from "./activity.js";
import { claimAttachments, commentInput, contextQuery, createComment, listThreads, resolveContext, threadView } from "../messaging/comments.js";

const id = z.string().min(1).max(64);
const clientKey = z.string().trim().min(8).max(64);

/** Valid designer moves for an adjustment request (PRD §9.3). Withdrawal is the customer's. */
export const ADJUSTMENT_TRANSITIONS: Record<string, string[]> = {
  submitted: ["under_review", "awaiting_clarification", "accepted", "declined"],
  under_review: ["awaiting_clarification", "accepted", "declined"],
  awaiting_clarification: ["under_review", "accepted", "declined"],
  accepted: ["in_progress", "completed", "declined"],
  in_progress: ["completed"],
  completed: [],
  declined: [],
  withdrawn: [],
};
const CLOSED_ADJUSTMENTS = ["completed", "declined", "withdrawn"];

const FULFILLMENT_STATUSES = ["not_ready", "ready", "out_for_delivery", "delivered"] as const;
const FITTING_STATUSES = ["scheduled", "completed", "cancelled"] as const;

const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const stamp = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const startOfToday = () => new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
const fullName = (c: { firstName: string; lastName: string | null }) => [c.firstName, c.lastName].filter(Boolean).join(" ");

/**
 * Designer workspace for a published order (Orders & Customers PRD, Part A).
 *
 * Every route checks the order belongs to the signed-in designer's business,
 * and every child record (garment, design, stage, fitting, payment…) is
 * looked up through that order, so an ID from another order reads as 404.
 * Drafts are edited in the order-creation flow; archived orders are read-only.
 */
export function orderWorkspaceRoutes({ db, mailer, env, storage }: Deps & { storage: Storage }) {
  return async function (app: FastifyInstance) {
    app.addHook("preHandler", requireUser(db));
    app.addContentTypeParser([...ORDER_FILE.TYPES], { parseAs: "buffer", bodyLimit: ORDER_FILE.MAX_BYTES }, (_req, body, done) => done(null, body));

    // ── Loading, guards, audit & notifications ─────────────────────────────

    async function loadOrder(request: FastifyRequest, { write = false } = {}) {
      const { orderId } = parse(z.object({ orderId: id }), request.params);
      const order = await db.order.findFirst({ where: { id: orderId, businessId: request.user!.businessId }, include: { customer: true, business: true } });
      // Same answer for "missing" and "another business's order".
      if (!order) throw new AppError("RESOURCE_NOT_FOUND", "Order not found.");
      if (write && order.status === "draft") throw new AppError("CONFLICT", "Finish creating this order before managing it here.");
      if (write && order.status === "archived") throw new AppError("CONFLICT", "This order is archived. Restore it to make changes.");
      return order;
    }
    type LoadedOrder = Awaited<ReturnType<typeof loadOrder>>;

    /** Records the change; optionally tells the customer (only once they've been invited). */
    async function log(
      request: FastifyRequest,
      order: LoadedOrder,
      eventType: string,
      opts: { entityType: string; entityId?: string; summary: string; customerVisible?: boolean; notify?: string; metadata?: Record<string, unknown> },
    ) {
      await audit(db, {
        eventType,
        actorType: "user",
        actorId: request.user!.userId,
        businessId: order.businessId,
        orderId: order.id,
        entityType: opts.entityType,
        entityId: opts.entityId ?? order.id,
        customerVisible: opts.customerVisible ?? false,
        metadata: { summary: opts.summary, ...opts.metadata },
      });
      if (opts.notify) await notifyCustomer(order, opts.notify);
    }

    async function notifyCustomer(order: LoadedOrder, summary: string) {
      const invited = await db.customerAccessToken.count({ where: { orderId: order.id, status: "active" } });
      if (!invited || order.status !== "active") return;
      try {
        await mailer.send({
          kind: "customer_update",
          to: order.customer.email,
          businessName: order.business.displayName || order.business.name,
          customerName: order.customer.firstName,
          orderReference: order.reference,
          summary,
          url: `${env.WEB_ORIGIN}/portal`,
        });
      } catch (err) {
        // A failed email never undoes the designer's change.
        console.error("customer notification failed", { orderId: order.id, err });
      }
    }

    // ── Order header, overview, edit, lifecycle (§3, §4) ───────────────────

    app.get("/orders/:orderId", async (request) => {
      const order = await loadOrder(request);
      const [garments, payments, access, badges] = await Promise.all([
        db.garment.count({ where: { orderId: order.id, archivedAt: null } }),
        db.payment.findMany({ where: { orderId: order.id } }),
        accessState(order.id),
        sectionBadges(order),
      ]);
      return ok(request, { order: headerView(order, garments, paymentSummary({ ...order, payments }), access.state, badges) });
    });

    app.get("/orders/:orderId/overview", async (request) => {
      const order = await loadOrder(request);
      const oid = order.id;
      const now = new Date();
      const [garments, files, stages, lastMessage, unread, adjustments, fittings, payments, issues, events] = await Promise.all([
        db.garment.findMany({ where: { orderId: oid, archivedAt: null }, orderBy: { position: "asc" }, include: { files: { where: { kind: "image" }, orderBy: { createdAt: "asc" }, take: 1 } } }),
        db.orderFile.findMany({ where: { orderId: oid }, include: { responses: { orderBy: { createdAt: "desc" }, take: 1 } } }),
        db.productionStage.findMany({ where: { orderId: oid }, orderBy: { position: "asc" } }),
        db.message.findFirst({ where: { orderId: oid }, orderBy: { createdAt: "desc" } }),
        db.message.findMany({ where: { orderId: oid, senderType: "customer", ...(order.designerReadMessagesAt ? { createdAt: { gt: order.designerReadMessagesAt } } : {}) }, orderBy: { createdAt: "desc" } }),
        db.adjustment.findMany({ where: { orderId: oid }, include: { notes: { orderBy: { createdAt: "desc" }, take: 1 } }, orderBy: { updatedAt: "desc" } }),
        db.fitting.findMany({ where: { orderId: oid, status: "scheduled" }, orderBy: { startsAt: "asc" } }),
        db.payment.findMany({ where: { orderId: oid }, orderBy: { createdAt: "desc" } }),
        db.fulfillmentIssue.findMany({ where: { orderId: oid, status: "open" }, orderBy: { createdAt: "desc" } }),
        db.activityEvent.findMany({ where: { orderId: oid }, orderBy: { createdAt: "desc" }, take: 8 }),
      ]);

      type Pending = { type: string; title: string; detail: string; section: string; item: string | null; priority: number; at: string };
      const pending: Pending[] = [];
      for (const i of issues) pending.push({ type: "fulfillment_issue", title: "Customer reported a problem", detail: i.description.slice(0, 120), section: "fulfillment", item: i.id, priority: 1, at: i.createdAt.toISOString() });
      for (const { row, label } of await listThreads(db, oid, {}, "designer")) {
        const t = threadView(row, "designer", () => "", label);
        if (t.visibility !== "customer" || !t.awaiting_reply) continue;
        const section = { order: "overview", garment: "garments", design: "designs", fitting: "fittings" }[t.context.type];
        const last = t.replies[t.replies.length - 1] ?? t;
        pending.push({ type: "comment", title: `${order.customer.firstName} commented on ${t.context.type === "order" ? "the order" : label}`, detail: last.body.slice(0, 120), section, item: t.context.type === "order" ? null : t.context.id, priority: 2, at: t.last_activity_at });
      }
      for (const f of files.filter((x) => x.approvalStatus === "changes_requested")) {
        pending.push({ type: "design_changes", title: `Changes requested on ${f.title} v${f.version}`, detail: f.responses[0]?.body?.slice(0, 120) ?? "Open the design to see the request", section: "designs", item: f.id, priority: 2, at: (f.responses[0]?.createdAt ?? f.updatedAt).toISOString() });
      }
      for (const a of adjustments.filter((x) => needsDesigner(x))) {
        pending.push({ type: "adjustment", title: a.status === "submitted" ? "Adjustment request awaiting review" : "Customer replied on an adjustment", detail: a.title, section: "adjustments", item: a.id, priority: 3, at: a.updatedAt.toISOString() });
      }
      for (const f of fittings.filter((x) => x.startsAt < now)) {
        pending.push({ type: "fitting_update", title: "Fitting date has passed", detail: `Mark “${f.title}” completed or reschedule it`, section: "fittings", item: f.id, priority: 3, at: f.startsAt.toISOString() });
      }
      if (unread.length) {
        pending.push({ type: "messages", title: `${unread.length} new message${unread.length === 1 ? "" : "s"} from ${order.customer.firstName}`, detail: unread[0]!.body.slice(0, 120), section: "conversations", item: null, priority: 4, at: unread[0]!.createdAt.toISOString() });
      }
      if (order.receiptConfirmedAt && order.status === "active" && !issues.length) {
        pending.push({ type: "complete_order", title: "Customer confirmed they received the order", detail: "Mark the order completed when you’re ready", section: "fulfillment", item: null, priority: 5, at: order.receiptConfirmedAt.toISOString() });
      }
      // Server-side ordering: priority first, then most recent.
      pending.sort((a, b) => a.priority - b.priority || b.at.localeCompare(a.at));

      const today = startOfToday();
      const progress = productionProgress(stages.map((s) => ({ ...s, visible: true })));
      const names = await actorNames(order, events);

      return ok(request, {
        summary: {
          occasion: order.occasion,
          description: order.description,
          created_at: order.createdAt.toISOString(),
          expected_completion: iso(order.expectedCompletion),
          currency: order.currency ?? order.business.currency,
          payments: paymentSummary({ ...order, payments }),
        },
        garments: garments.map((g) => ({ id: g.id, name: g.name, category: g.category, type: g.type, quantity: g.quantity, image: g.files[0] ? fileUrl(oid, g.files[0]) : null })),
        production: {
          progress,
          configured: stages.length > 0,
          on_hold: stages.some((s) => s.status === "on_hold"),
          overdue: stages.filter((s) => isOverdue(s, today)).map((s) => s.name),
          upcoming: stages.filter((s) => s.status === "not_started").slice(0, 3).map((s) => ({ id: s.id, name: s.name, expected_date: iso(s.expectedDate) })),
        },
        collaboration: {
          latest_message: lastMessage ? { sender: lastMessage.senderType, body: lastMessage.body.slice(0, 200), created_at: lastMessage.createdAt.toISOString() } : null,
          unread_messages: unread.length,
          awaiting_approval: files.filter((f) => f.approvalStatus === "awaiting").length,
          changes_requested: files.filter((f) => f.approvalStatus === "changes_requested").length,
          adjustments_pending: adjustments.filter((a) => needsDesigner(a)).length,
          open_issues: issues.length,
          designs: files.length,
          upcoming_fittings: fittings.filter((f) => f.startsAt >= now).slice(0, 2).map(fittingView),
        },
        pending_actions: pending,
        recent_activity: events.map((e) => eventView(e, names)),
      });
    });

    app.patch("/orders/:orderId", async (request) => {
      const order = await loadOrder(request, { write: true });
      const body = parse(
        z.object({
          title: required("an order name", 120).optional(),
          occasion: text(60),
          description: text(2000),
          expected_completion: dateField,
          /** Optimistic concurrency: the updated_at the form was loaded with. */
          updated_at: z.string().optional(),
        }),
        request.body,
      );
      if (body.updated_at && body.updated_at !== order.updatedAt.toISOString()) {
        throw new AppError("CONFLICT", "This order changed since you opened it. Reload to see the latest details.");
      }
      const raw = (request.body ?? {}) as Record<string, unknown>;
      await db.order.update({
        where: { id: order.id },
        data: {
          title: body.title,
          occasion: "occasion" in raw ? body.occasion : undefined,
          description: "description" in raw ? body.description : undefined,
          expectedCompletion: "expected_completion" in raw ? body.expected_completion : undefined,
        },
      });
      await log(request, order, "order.updated", { entityType: "Order", summary: "updated the order details" });
      return respondHeader(request, order.id);
    });

    /** Overall order status: active ⇄ completed. Archive has its own route. */
    app.post("/orders/:orderId/status", async (request) => {
      const order = await loadOrder(request, { write: true });
      const { status } = parse(z.object({ status: z.enum(["active", "completed"], { error: "Choose a status." }) }), request.body);
      if (status === "completed") {
        const open = await db.fulfillmentIssue.count({ where: { orderId: order.id, status: "open" } });
        if (open) throw new AppError("CONFLICT", "Resolve the customer’s reported problem before completing this order.");
      }
      if (status !== order.status) {
        await db.order.update({ where: { id: order.id }, data: { status, completedAt: status === "completed" ? new Date() : null } });
        await log(request, order, status === "completed" ? "order.completed" : "order.reopened", {
          entityType: "Order",
          summary: status === "completed" ? "marked the order completed" : "reopened the order",
          customerVisible: true,
        });
      }
      return respondHeader(request, order.id);
    });

    app.post("/orders/:orderId/archive", async (request) => {
      const order = await loadOrder(request);
      if (order.status === "draft") throw new AppError("CONFLICT", "Drafts can be deleted instead of archived.");
      if (order.status !== "archived") {
        await db.order.update({ where: { id: order.id }, data: { status: "archived", statusBeforeArchive: order.status, archivedAt: new Date() } });
        await log(request, order, "order.archived", { entityType: "Order", summary: "archived the order" });
      }
      return respondHeader(request, order.id);
    });

    app.post("/orders/:orderId/restore", async (request) => {
      const order = await loadOrder(request);
      if (order.status === "archived") {
        const back = order.statusBeforeArchive === "completed" ? "completed" : "active";
        await db.order.update({ where: { id: order.id }, data: { status: back, statusBeforeArchive: null, archivedAt: null } });
        await log(request, order, "order.restored", { entityType: "Order", summary: "restored the order from the archive" });
      }
      return respondHeader(request, order.id);
    });

    // ── Garments & measurements (§5) ───────────────────────────────────────

    const garmentInput = z.object({
      name: required("a garment name", 80),
      category: z.enum(Object.keys(GARMENT_CATEGORIES) as [string, ...string[]], { error: "Choose a category." }),
      type: required("a garment type", 60),
      quantity: z.number({ error: "Enter a quantity." }).int().min(1, { error: "Quantity must be at least 1." }).max(999),
      price: money.nullish(),
      description: text(1000),
    });

    app.get("/orders/:orderId/garments", async (request) => {
      const order = await loadOrder(request);
      const [garments, profile] = await Promise.all([
        db.garment.findMany({
          where: { orderId: order.id },
          orderBy: [{ archivedAt: "asc" }, { position: "asc" }],
          include: { files: { orderBy: { createdAt: "asc" } }, _count: { select: { adjustments: true, fittings: true } } },
        }),
        order.measurementProfileId ? db.measurementProfile.findUnique({ where: { id: order.measurementProfileId } }) : null,
      ]);
      return ok(request, {
        garments: garments.map((g) => ({
          ...garmentBase(g),
          image: firstImage(order.id, g.files),
          design_count: g.files.length,
          adjustment_count: g._count.adjustments,
          fitting_count: g._count.fittings,
        })),
        measurements: { recorded: Boolean(profile), shared: order.measurementsVisible },
      });
    });

    app.post("/orders/:orderId/garments", async (request) => {
      const order = await loadOrder(request, { write: true });
      const body = parse(garmentInput, request.body);
      const count = await db.garment.count({ where: { orderId: order.id } });
      if (count >= 20) throw new AppError("CONFLICT", "An order can have up to 20 garments.");
      const g = await db.garment.create({ data: { orderId: order.id, position: count, ...body, price: body.price ?? null } });
      await log(request, order, "garment.added", { entityType: "Garment", entityId: g.id, summary: `added the garment “${g.name}”`, customerVisible: true });
      return ok(request, { garment: garmentBase(g) });
    });

    async function ownedGarment(request: FastifyRequest, orderId: string) {
      const { garmentId } = parse(z.object({ garmentId: id }), request.params);
      const g = await db.garment.findFirst({ where: { id: garmentId, orderId } });
      if (!g) throw new AppError("RESOURCE_NOT_FOUND", "Garment not found.");
      return g;
    }

    app.get("/orders/:orderId/garments/:garmentId", async (request) => {
      const order = await loadOrder(request);
      const g = await ownedGarment(request, order.id);
      const [files, fittings, adjustments, profile] = await Promise.all([
        db.orderFile.findMany({ where: { orderId: order.id, garmentId: g.id }, orderBy: { createdAt: "asc" } }),
        db.fitting.findMany({ where: { orderId: order.id, garments: { some: { id: g.id } } }, orderBy: { startsAt: "asc" } }),
        db.adjustment.findMany({ where: { orderId: order.id, garmentId: g.id }, orderBy: { createdAt: "desc" } }),
        order.measurementProfileId ? db.measurementProfile.findUnique({ where: { id: order.measurementProfileId } }) : null,
      ]);
      return ok(request, {
        garment: {
          ...garmentBase(g),
          designs: files.map((f) => designSummary(order.id, f)),
          fittings: fittings.map(fittingView),
          adjustments: adjustments.map((a) => ({ id: a.id, title: a.title, status: a.status, created_at: a.createdAt.toISOString() })),
        },
        measurements: measurementView(profile, order.measurementsVisible),
      });
    });

    app.patch("/orders/:orderId/garments/:garmentId", async (request) => {
      const order = await loadOrder(request, { write: true });
      const g = await ownedGarment(request, order.id);
      if (g.archivedAt) throw new AppError("CONFLICT", "Restore this garment before editing it.");
      const body = parse(garmentInput.partial(), request.body);
      const updated = await db.garment.update({ where: { id: g.id }, data: { ...body, price: body.price === undefined ? undefined : (body.price ?? null) } });
      await log(request, order, "garment.updated", { entityType: "Garment", entityId: g.id, summary: `updated the garment “${updated.name}”`, customerVisible: true });
      return ok(request, { garment: garmentBase(updated) });
    });

    /** Garments are archived, never deleted, so designs, fittings and adjustments keep their history. */
    app.post("/orders/:orderId/garments/:garmentId/archive", async (request) => {
      const order = await loadOrder(request, { write: true });
      const g = await ownedGarment(request, order.id);
      const { archived } = parse(z.object({ archived: z.boolean() }), request.body);
      if (archived && !g.archivedAt) {
        const active = await db.garment.count({ where: { orderId: order.id, archivedAt: null } });
        if (active <= 1) throw new AppError("CONFLICT", "An order needs at least one garment. Add another before archiving this one.");
      }
      const updated = await db.garment.update({ where: { id: g.id }, data: { archivedAt: archived ? (g.archivedAt ?? new Date()) : null } });
      await log(request, order, archived ? "garment.archived" : "garment.restored", { entityType: "Garment", entityId: g.id, summary: `${archived ? "archived" : "restored"} the garment “${g.name}”` });
      return ok(request, { garment: garmentBase(updated) });
    });

    app.get("/orders/:orderId/measurements", async (request) => {
      const order = await loadOrder(request);
      const profile = order.measurementProfileId ? await db.measurementProfile.findUnique({ where: { id: order.measurementProfileId } }) : null;
      return ok(request, { measurements: measurementView(profile, order.measurementsVisible) });
    });

    /** Saving creates a new profile version; earlier orders keep the version they used. */
    app.put("/orders/:orderId/measurements", async (request) => {
      const order = await loadOrder(request, { write: true });
      const body = parse(
        z.object({
          values: z
            .record(z.string(), z.number().min(MEASUREMENT_HARD_RANGE.min, { error: "Measurements must be above zero." }).max(MEASUREMENT_HARD_RANGE.max, { error: "One of the measurements is far too large — check the unit (in/cm)." }))
            .refine((v) => Object.keys(v).every((k) => MEASUREMENT_KEYS.includes(k)), { error: "Unknown measurement." })
            .refine((v) => Object.keys(v).length > 0, { error: "Record at least one measurement." }),
          unit: z.enum(["in", "cm"]).default("in"),
          notes: text(1000),
        }),
        request.body,
      );
      const latest = await db.measurementProfile.findFirst({ where: { customerId: order.customerId }, orderBy: { version: "desc" } });
      const profile = await db.measurementProfile.create({
        data: { customerId: order.customerId, version: (latest?.version ?? 0) + 1, values: JSON.stringify(body.values), unit: body.unit, notes: body.notes },
      });
      await db.order.update({ where: { id: order.id }, data: { measurementProfileId: profile.id, measurementMode: "now" } });
      await log(request, order, "measurements.updated", { entityType: "MeasurementProfile", entityId: profile.id, summary: `saved measurements (version ${profile.version})` });
      return ok(request, { measurements: measurementView(profile, order.measurementsVisible) });
    });

    app.post("/orders/:orderId/measurements/visibility", async (request) => {
      const order = await loadOrder(request, { write: true });
      const { shared } = parse(z.object({ shared: z.boolean() }), request.body);
      if (shared && !order.measurementProfileId) throw new AppError("CONFLICT", "Record measurements before sharing them.");
      await db.order.update({ where: { id: order.id }, data: { measurementsVisible: shared } });
      await log(request, order, shared ? "measurements.shared" : "measurements.unshared", {
        entityType: "Order",
        summary: shared ? "shared measurements with the customer (read-only)" : "stopped sharing measurements with the customer",
      });
      const profile = order.measurementProfileId ? await db.measurementProfile.findUnique({ where: { id: order.measurementProfileId } }) : null;
      return ok(request, { measurements: measurementView(profile, shared) });
    });

    // ── Designs & versions (§6) ────────────────────────────────────────────

    const designInclude = {
      garment: true,
      versions: { orderBy: { version: "desc" } },
      responses: { orderBy: { createdAt: "asc" }, include: { attachments: true } },
    } satisfies Prisma.OrderFileInclude;

    async function ownedDesign(request: FastifyRequest, orderId: string) {
      const { designId } = parse(z.object({ designId: id }), request.params);
      const f = await db.orderFile.findFirst({ where: { id: designId, orderId }, include: designInclude });
      if (!f) throw new AppError("RESOURCE_NOT_FOUND", "Design not found.");
      return f;
    }

    app.get("/orders/:orderId/designs", async (request) => {
      const order = await loadOrder(request);
      const files = await db.orderFile.findMany({
        where: { orderId: order.id },
        orderBy: { updatedAt: "desc" },
        include: { garment: true, responses: { where: { kind: { not: "approval" } }, orderBy: { createdAt: "desc" }, take: 1 } },
      });
      return ok(request, {
        designs: files.map((f) => ({
          ...designSummary(order.id, f),
          garment: f.garment ? { id: f.garment.id, name: f.garment.name } : null,
          latest_feedback: f.responses[0] ? { kind: f.responses[0].kind, body: f.responses[0].body, created_at: f.responses[0].createdAt.toISOString() } : null,
        })),
      });
    });

    app.post("/orders/:orderId/designs", async (request) => {
      const order = await loadOrder(request, { write: true });
      const query = parse(z.object({ garment_id: id.optional(), title: z.string().trim().max(120).optional() }), request.query);
      if (query.garment_id && !(await db.garment.count({ where: { id: query.garment_id, orderId: order.id } }))) {
        throw new AppError("VALIDATION_ERROR", "That garment isn’t part of this order.");
      }
      const { bytes, mime } = readUpload(request.body);
      const fileName = cleanName(request.headers["x-file-name"]);
      const key = await storage.put(`orders/${order.id}`, bytes);
      // New designs start private: sharing with the customer is an explicit step.
      const f = await db.orderFile.create({
        data: {
          orderId: order.id,
          garmentId: query.garment_id ?? null,
          kind: mime === "application/pdf" ? "document" : "image",
          title: (query.title || fileName.replace(/\.[a-z0-9]+$/i, "")).slice(0, 120) || "Design",
          fileName,
          mime,
          size: bytes.length,
          storageKey: key,
          visibility: "business",
          versions: { create: { version: 1, fileName, mime, size: bytes.length, storageKey: key } },
        },
        include: designInclude,
      });
      await log(request, order, "design.created", { entityType: "OrderFile", entityId: f.id, summary: `uploaded the design “${f.title}”` });
      return ok(request, { design: designDetail(order.id, f) });
    });

    app.get("/orders/:orderId/designs/:designId", async (request) => {
      const order = await loadOrder(request);
      return ok(request, { design: designDetail(order.id, await ownedDesign(request, order.id)) });
    });

    app.patch("/orders/:orderId/designs/:designId", async (request) => {
      const order = await loadOrder(request, { write: true });
      const f = await ownedDesign(request, order.id);
      const body = parse(
        z.object({
          title: required("a title", 120).optional(),
          description: text(1000),
          designer_note: text(1000),
          internal_note: text(2000),
          garment_id: id.nullish(),
          visibility: z.enum(["customer", "business"]).optional(),
        }),
        request.body,
      );
      const raw = (request.body ?? {}) as Record<string, unknown>;
      if (body.garment_id && !(await db.garment.count({ where: { id: body.garment_id, orderId: order.id } }))) {
        throw new AppError("VALIDATION_ERROR", "That garment isn’t part of this order.");
      }
      const hiding = body.visibility === "business" && f.visibility === "customer";
      await db.orderFile.update({
        where: { id: f.id },
        data: {
          title: body.title,
          description: "description" in raw ? body.description : undefined,
          designerNote: "designer_note" in raw ? body.designer_note : undefined,
          internalNote: "internal_note" in raw ? body.internal_note : undefined,
          garmentId: "garment_id" in raw ? (body.garment_id ?? null) : undefined,
          visibility: body.visibility,
          // A private design can't be waiting for the customer.
          ...(hiding && f.approvalStatus !== "approved" ? { approvalRequested: false, approvalStatus: null } : {}),
        },
      });
      if (body.visibility && body.visibility !== f.visibility) {
        await log(request, order, hiding ? "design.hidden" : "design.shared", {
          entityType: "OrderFile",
          entityId: f.id,
          summary: hiding ? `made “${f.title}” private` : `shared “${f.title}” with the customer`,
          customerVisible: !hiding,
          notify: hiding ? undefined : `shared a new design, “${body.title ?? f.title}”`,
        });
      } else {
        await log(request, order, "design.updated", { entityType: "OrderFile", entityId: f.id, summary: `updated “${body.title ?? f.title}”` });
      }
      return ok(request, { design: designDetail(order.id, await ownedDesign(request, order.id)) });
    });

    /** A new immutable version. It never inherits approval: if the design was in review, the new version is awaiting review. */
    app.post("/orders/:orderId/designs/:designId/versions", async (request) => {
      const order = await loadOrder(request, { write: true });
      const f = await ownedDesign(request, order.id);
      const { bytes, mime } = readUpload(request.body);
      const note = cleanNote(request.headers["x-version-note"]);
      const fileName = cleanName(request.headers["x-file-name"]);
      const key = await storage.put(`orders/${order.id}`, bytes);
      const inReview = f.visibility === "customer" && f.approvalRequested;
      const version = f.version + 1;
      await db.orderFile.update({
        where: { id: f.id },
        data: {
          storageKey: key,
          mime,
          size: bytes.length,
          kind: mime === "application/pdf" ? "document" : "image",
          fileName,
          version,
          designerNote: note ?? f.designerNote,
          approvalStatus: inReview ? "awaiting" : null,
          versions: { create: { version, fileName, mime, size: bytes.length, storageKey: key, note } },
        },
      });
      await log(request, order, "design.version_uploaded", {
        entityType: "OrderFile",
        entityId: f.id,
        summary: `uploaded version ${version} of “${f.title}”`,
        customerVisible: f.visibility === "customer",
        notify: f.visibility === "customer" ? `shared version ${version} of “${f.title}”${inReview ? " for your review" : ""}` : undefined,
      });
      return ok(request, { design: designDetail(order.id, await ownedDesign(request, order.id)) });
    });

    app.get("/orders/:orderId/designs/:designId/versions/:version/content", async (request, reply) => {
      const order = await loadOrder(request);
      const f = await ownedDesign(request, order.id);
      const { version } = parse(z.object({ version: z.coerce.number().int().min(1) }), request.params);
      const v = f.versions.find((x) => x.version === version);
      if (!v) throw new AppError("RESOURCE_NOT_FOUND", "Version not found.");
      const bytes = await storage.get(v.storageKey);
      if (!bytes) throw new AppError("RESOURCE_NOT_FOUND", "File not found.");
      return sendFile(reply, bytes, v.mime, v.fileName);
    });

    app.post("/orders/:orderId/designs/:designId/review", async (request) => {
      const order = await loadOrder(request, { write: true });
      const f = await ownedDesign(request, order.id);
      if (f.approvalStatus === "approved") throw new AppError("CONFLICT", "The customer already approved this version. Upload a new version to ask again.");
      if (f.approvalStatus !== "awaiting") {
        await db.orderFile.update({ where: { id: f.id }, data: { visibility: "customer", approvalRequested: true, approvalStatus: "awaiting" } });
        await log(request, order, "design.review_requested", {
          entityType: "OrderFile",
          entityId: f.id,
          summary: `sent “${f.title}” v${f.version} for the customer’s review`,
          customerVisible: true,
          notify: `shared “${f.title}” for your review`,
        });
      }
      return ok(request, { design: designDetail(order.id, await ownedDesign(request, order.id)) });
    });

    app.post("/orders/:orderId/designs/:designId/withdraw", async (request) => {
      const order = await loadOrder(request, { write: true });
      const f = await ownedDesign(request, order.id);
      if (f.approvalStatus !== "awaiting" && f.approvalStatus !== "changes_requested") throw new AppError("CONFLICT", "This design isn’t in review.");
      await db.orderFile.update({ where: { id: f.id }, data: { approvalRequested: false, approvalStatus: null } });
      await log(request, order, "design.review_withdrawn", { entityType: "OrderFile", entityId: f.id, summary: `withdrew “${f.title}” from review`, customerVisible: true });
      return ok(request, { design: designDetail(order.id, await ownedDesign(request, order.id)) });
    });

    // ── Production stages (§7) ─────────────────────────────────────────────

    const stageInput = z.object({
      name: required("a stage name", 80),
      description: text(500),
      status: z.enum(STAGE_STATUSES).optional(),
      expected_date: dateField,
      completed_at: dateField,
      visible: z.boolean().optional(),
      note: text(1000),
      customer_update: text(1000),
      hold_reason: text(300),
    });

    app.get("/orders/:orderId/production-stages", async (request) => {
      const order = await loadOrder(request);
      return ok(request, await productionView(order.id));
    });

    app.post("/orders/:orderId/production-stages", async (request) => {
      const order = await loadOrder(request, { write: true });
      const body = parse(stageInput, request.body);
      const count = await db.productionStage.count({ where: { orderId: order.id } });
      if (count >= 30) throw new AppError("CONFLICT", "Keep it to 30 stages or fewer.");
      const status = body.status ?? "not_started";
      const s = await db.productionStage.create({
        data: {
          orderId: order.id,
          position: count,
          name: body.name,
          description: body.description,
          status,
          expectedDate: body.expected_date,
          completedAt: status === "completed" ? (body.completed_at ?? new Date()) : null,
          visible: body.visible ?? true,
          note: body.note,
          customerUpdate: body.customer_update,
          holdReason: body.hold_reason,
        },
      });
      await log(request, order, "stage.created", { entityType: "ProductionStage", entityId: s.id, summary: `added the stage “${s.name}”`, customerVisible: s.visible });
      return ok(request, await productionView(order.id));
    });

    app.patch("/orders/:orderId/production-stages/:stageId", async (request) => {
      const order = await loadOrder(request, { write: true });
      const { stageId } = parse(z.object({ stageId: id }), request.params);
      const s = await db.productionStage.findFirst({ where: { id: stageId, orderId: order.id } });
      if (!s) throw new AppError("RESOURCE_NOT_FOUND", "Stage not found.");
      const body = parse(stageInput.partial(), request.body);
      const raw = (request.body ?? {}) as Record<string, unknown>;
      const status = body.status ?? s.status;
      const has = (k: string) => k in raw;
      const updated = await db.productionStage.update({
        where: { id: s.id },
        data: {
          name: body.name,
          description: has("description") ? body.description : undefined,
          status,
          expectedDate: has("expected_date") ? body.expected_date : undefined,
          completedAt: status === "completed" ? (body.completed_at ?? s.completedAt ?? new Date()) : null,
          visible: body.visible,
          note: has("note") ? body.note : undefined,
          customerUpdate: has("customer_update") ? body.customer_update : undefined,
          holdReason: status === "on_hold" || status === "skipped" ? (has("hold_reason") ? body.hold_reason : s.holdReason) : null,
        },
      });
      const visible = updated.visible;
      const newUpdate = has("customer_update") && body.customer_update && body.customer_update !== s.customerUpdate;
      if (status !== s.status) {
        await log(request, order, "stage.status_changed", {
          entityType: "ProductionStage",
          entityId: s.id,
          summary: `moved “${updated.name}” to ${status.replace(/_/g, " ")}`,
          customerVisible: visible && status !== "skipped",
          metadata: { from: s.status, to: status },
          notify: visible && status === "completed" ? `completed “${updated.name}”` : undefined,
        });
      }
      if (newUpdate) {
        await log(request, order, "stage.customer_update", {
          entityType: "ProductionStage",
          entityId: s.id,
          summary: `posted a progress update on “${updated.name}”`,
          customerVisible: visible,
          notify: visible ? `posted a progress update on “${updated.name}”` : undefined,
        });
      } else if (status === s.status) {
        await log(request, order, "stage.updated", { entityType: "ProductionStage", entityId: s.id, summary: `updated the stage “${updated.name}”` });
      }
      return ok(request, await productionView(order.id));
    });

    app.put("/orders/:orderId/production-stages/order", async (request) => {
      const order = await loadOrder(request, { write: true });
      const { ids } = parse(z.object({ ids: z.array(id).max(30) }), request.body);
      const stages = await db.productionStage.findMany({ where: { orderId: order.id } });
      if (ids.length !== stages.length || new Set(ids).size !== ids.length || !ids.every((x) => stages.some((s) => s.id === x))) {
        throw new AppError("CONFLICT", "The stages changed since you opened this page. Reload and try again.");
      }
      await db.$transaction(ids.map((sid, position) => db.productionStage.update({ where: { id: sid }, data: { position } })));
      await log(request, order, "stage.reordered", { entityType: "Order", summary: "reordered the production stages" });
      return ok(request, await productionView(order.id));
    });

    /** Only untouched stages can be removed; anything with history should be skipped instead. */
    app.delete("/orders/:orderId/production-stages/:stageId", async (request) => {
      const order = await loadOrder(request, { write: true });
      const { stageId } = parse(z.object({ stageId: id }), request.params);
      const s = await db.productionStage.findFirst({ where: { id: stageId, orderId: order.id } });
      if (!s) throw new AppError("RESOURCE_NOT_FOUND", "Stage not found.");
      if (s.status !== "not_started" || s.customerUpdate) throw new AppError("CONFLICT", "This stage has progress. Mark it skipped instead of removing it.");
      await db.$transaction(async (tx) => {
        await tx.productionStage.delete({ where: { id: s.id } });
        const rest = await tx.productionStage.findMany({ where: { orderId: order.id }, orderBy: { position: "asc" } });
        for (const [position, r] of rest.entries()) await tx.productionStage.update({ where: { id: r.id }, data: { position } });
      });
      await log(request, order, "stage.removed", { entityType: "ProductionStage", entityId: s.id, summary: `removed the stage “${s.name}”` });
      return ok(request, await productionView(order.id));
    });

    // ── Conversation (§8) ──────────────────────────────────────────────────

    /**
     * The order's single conversation (the order is the conversation). Newest
     * page (marks it read), ?before= for older, or ?after= for live updates
     * (doesn't mark read; the page calls POST /messages/read when visible).
     */
    app.get("/orders/:orderId/conversation", async (request) => {
      const order = await loadOrder(request);
      const q = parse(
        z.object({ before: z.iso.datetime().optional(), after: z.iso.datetime().optional(), limit: z.coerce.number().int().min(1).max(50).default(30) }),
        request.query,
      );
      const rows = await db.message.findMany({
        where: { orderId: order.id, ...(q.before ? { createdAt: { lt: new Date(q.before) } } : q.after ? { createdAt: { gt: new Date(q.after) } } : {}) },
        orderBy: { createdAt: q.after ? "asc" : "desc" },
        take: q.limit + 1,
        include: messageInclude,
      });
      if (!q.before && !q.after) await db.order.update({ where: { id: order.id }, data: { designerReadMessagesAt: new Date() } });
      const page = rows.slice(0, q.limit);
      const fresh = await db.order.findUniqueOrThrow({ where: { id: order.id }, select: { customerReadMessagesAt: true, designerReadMessagesAt: true } });
      return ok(request, {
        messages: (q.after ? page : page.reverse()).map((m) => messageView(order.id, m)),
        has_more: rows.length > q.limit,
        // Own messages created at or before other_read_at have been seen by the customer.
        read_state: { other_read_at: stamp(fresh.customerReadMessagesAt), my_read_at: stamp(fresh.designerReadMessagesAt) },
        customer: { name: fullName(order.customer), invited: (await accessState(order.id)).active },
      });
    });

    app.post("/orders/:orderId/messages/read", async (request) => {
      const order = await loadOrder(request);
      const at = new Date();
      await db.order.update({ where: { id: order.id }, data: { designerReadMessagesAt: at } });
      return ok(request, { read_at: at.toISOString() });
    });

    app.post("/orders/:orderId/messages", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (request) => {
      const order = await loadOrder(request, { write: true });
      const body = parse(
        z.object({
          body: z.string({ error: "Write a message." }).trim().min(1, { error: "Write a message." }).max(4000, { error: "Keep it under 4,000 characters." }),
          client_key: clientKey,
          attachment_ids: z.array(id).max(5, { error: "Attach up to 5 files." }).default([]),
          reply_to_id: id.nullish(),
        }),
        request.body,
      );
      // Idempotent: a retried send returns the message that already went through.
      const existing = await db.message.findUnique({ where: { orderId_clientKey: { orderId: order.id, clientKey: body.client_key } }, include: messageInclude });
      if (existing) return ok(request, { message: messageView(order.id, existing) });
      if (body.reply_to_id && !(await db.message.count({ where: { id: body.reply_to_id, orderId: order.id } }))) {
        throw new AppError("RESOURCE_NOT_FOUND", "The message you’re replying to isn’t available.");
      }
      const user = await db.user.findUniqueOrThrow({ where: { id: request.user!.userId } });
      const message = await db.$transaction(async (tx) => {
        const m = await tx.message.create({
          data: { orderId: order.id, senderType: "designer", senderName: order.business.displayName || order.business.name || user.firstName, body: body.body, clientKey: body.client_key, replyToId: body.reply_to_id ?? null },
        });
        await claimAttachments(tx, { orderId: order.id, ids: body.attachment_ids, uploadedBy: "designer" }, { messageId: m.id });
        await tx.order.update({ where: { id: order.id }, data: { designerReadMessagesAt: new Date() } });
        return tx.message.findUniqueOrThrow({ where: { id: m.id }, include: messageInclude });
      });
      await log(request, order, "message.sent", { entityType: "Message", entityId: message.id, summary: "sent a message", customerVisible: true, notify: "sent you a message" });
      return ok(request, { message: messageView(order.id, message) });
    });

    app.post("/orders/:orderId/attachments", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request) => {
      const order = await loadOrder(request, { write: true });
      const { bytes, mime } = readUpload(request.body);
      const key = await storage.put(`orders/${order.id}/designer`, bytes);
      const a = await db.attachment.create({ data: { orderId: order.id, uploadedBy: "designer", fileName: cleanName(request.headers["x-file-name"]), mime, size: bytes.length, storageKey: key } });
      return ok(request, { attachment: attachmentView(order.id, a) });
    });

    app.get("/orders/:orderId/attachments/:attachmentId", async (request, reply) => {
      const order = await loadOrder(request);
      const { attachmentId } = parse(z.object({ attachmentId: id }), request.params);
      const a = await db.attachment.findFirst({ where: { id: attachmentId, orderId: order.id } });
      if (!a) throw new AppError("RESOURCE_NOT_FOUND", "File not found.");
      const bytes = await storage.get(a.storageKey);
      if (!bytes) throw new AppError("RESOURCE_NOT_FOUND", "File not found.");
      return sendFile(reply, bytes, a.mime, a.fileName);
    });

    // ── Contextual comments ────────────────────────────────────────────────

    const designerFileUrl = (orderId: string) => (a: { id: string }) => `/api/v1/orders/${orderId}/attachments/${a.id}`;

    app.get("/orders/:orderId/comments", async (request) => {
      const order = await loadOrder(request);
      const q = parse(contextQuery, request.query);
      if (q.context_type) await resolveContext(db, order.id, { type: q.context_type, id: q.context_id ?? (q.context_type === "order" ? order.id : null), version: q.version }, "designer");
      const threads = await listThreads(db, order.id, { type: q.context_type, id: q.context_type === "order" ? order.id : q.context_id, version: q.version }, "designer");
      return ok(request, { comments: threads.map(({ row, label }) => threadView(row, "designer", designerFileUrl(order.id), label)) });
    });

    app.post("/orders/:orderId/comments", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (request) => {
      const order = await loadOrder(request, { write: true });
      const input = parse(commentInput, request.body);
      const user = await db.user.findUniqueOrThrow({ where: { id: request.user!.userId } });
      const out = await createComment(db, {
        orderId: order.id,
        author: { type: "designer", id: user.id, name: order.business.displayName || order.business.name || user.firstName },
        input,
      });
      if (out.created) {
        const ctx = out.context;
        const shared = out.comment.visibility === "customer";
        const what = ctx.type === "order" ? "the order" : `“${ctx.label}”`;
        await log(request, order, shared ? "comment.created" : "comment.internal", {
          entityType: { order: "Order", garment: "Garment", design: "OrderFile", fitting: "Fitting" }[ctx.type],
          entityId: ctx.id,
          summary: `${out.comment.parentId ? "replied to a comment on" : shared ? "commented on" : "added an internal note on"} ${what}`,
          customerVisible: shared,
          notify: shared ? `${out.comment.parentId ? "replied to a comment on" : "commented on"} ${what}` : undefined,
        });
      }
      return ok(request, { comment: threadView(out.thread, "designer", designerFileUrl(order.id), out.context.label) });
    });

    // ── Inbox: every order conversation in the workspace ───────────────────

    async function inbox(businessId: string) {
      // One pass in SQL: last message, unread customer messages and comment
      // threads where the customer spoke last, per order.
      return db.$queryRaw<
        Array<{ id: string; last_message_at: Date | null; unread: bigint | number; comments_awaiting: bigint | number; last_comment_at: Date | null }>
      >`
        SELECT o."id",
          (SELECT MAX(m."createdAt") FROM "Message" m WHERE m."orderId" = o."id") AS last_message_at,
          (SELECT COUNT(*) FROM "Message" m WHERE m."orderId" = o."id" AND m."senderType" = 'customer'
             AND (o."designerReadMessagesAt" IS NULL OR m."createdAt" > o."designerReadMessagesAt")) AS unread,
          (SELECT COUNT(*) FROM "Comment" c WHERE c."orderId" = o."id" AND c."parentId" IS NULL AND c."visibility" = 'customer'
             AND (SELECT r."authorType" FROM "Comment" r WHERE (r."id" = c."id" OR r."parentId" = c."id") AND r."visibility" = 'customer'
                  ORDER BY r."createdAt" DESC LIMIT 1) = 'customer') AS comments_awaiting,
          (SELECT MAX(c."createdAt") FROM "Comment" c WHERE c."orderId" = o."id" AND c."visibility" = 'customer') AS last_comment_at
        FROM "Order" o
        WHERE o."businessId" = ${businessId} AND o."status" <> 'draft'`;
    }

    app.get("/conversations", async (request) => {
      const q = parse(
        z.object({ filter: z.enum(["all", "unread", "awaiting"]).default("all"), page: z.coerce.number().int().min(1).max(1000).default(1) }),
        request.query,
      );
      const rows = (await inbox(request.user!.businessId))
        .map((r) => ({
          id: r.id,
          unread: Number(r.unread),
          awaiting: Number(r.comments_awaiting),
          lastMessageAt: r.last_message_at,
          lastActivity: [r.last_message_at, r.last_comment_at].filter(Boolean).sort((a, b) => b!.getTime() - a!.getTime())[0] ?? null,
        }))
        .filter((r) => r.lastActivity);
      const totals = {
        unread_conversations: rows.filter((r) => r.unread > 0).length,
        unread_messages: rows.reduce((n, r) => n + r.unread, 0),
        comments_awaiting_reply: rows.reduce((n, r) => n + r.awaiting, 0),
      };
      const filtered = rows
        .filter((r) => (q.filter === "unread" ? r.unread > 0 : q.filter === "awaiting" ? r.awaiting > 0 : true))
        .sort((a, b) => b.lastActivity!.getTime() - a.lastActivity!.getTime());
      const PAGE = 25;
      const pageRows = filtered.slice((q.page - 1) * PAGE, q.page * PAGE);
      const orders = await db.order.findMany({ where: { id: { in: pageRows.map((r) => r.id) } }, include: { customer: true } });
      const lastMessages = await Promise.all(
        pageRows.map((r) => (r.lastMessageAt ? db.message.findFirst({ where: { orderId: r.id }, orderBy: { createdAt: "desc" }, include: { attachments: { select: { id: true } } } }) : null)),
      );
      return ok(request, {
        conversations: pageRows.map((r, i) => {
          const o = orders.find((x) => x.id === r.id)!;
          const m = lastMessages[i];
          return {
            order: { id: o.id, reference: o.reference, title: o.title, status: o.status },
            customer: { id: o.customerId, name: fullName(o.customer) },
            last_message: m ? { sender: m.senderType, body: m.body.slice(0, 140), has_attachments: m.attachments.length > 0, created_at: m.createdAt.toISOString() } : null,
            unread_count: r.unread,
            comments_awaiting_reply: r.awaiting,
            last_activity_at: r.lastActivity!.toISOString(),
          };
        }),
        totals,
        page: q.page,
        page_size: PAGE,
        total: filtered.length,
      });
    });

    /** Small, frequent call for the navigation badge. */
    app.get("/conversations/unread", async (request) => {
      const rows = await inbox(request.user!.businessId);
      return ok(request, {
        unread_conversations: rows.filter((r) => Number(r.unread) > 0).length,
        unread_messages: rows.reduce((n, r) => n + Number(r.unread), 0),
        comments_awaiting_reply: rows.reduce((n, r) => n + Number(r.comments_awaiting), 0),
      });
    });

    // ── Adjustments (§9) ───────────────────────────────────────────────────

    const adjInclude = { garment: true, fitting: true, notes: { orderBy: { createdAt: "asc" } }, attachments: true } satisfies Prisma.AdjustmentInclude;

    app.get("/orders/:orderId/adjustments", async (request) => {
      const order = await loadOrder(request);
      const rows = await db.adjustment.findMany({ where: { orderId: order.id }, orderBy: { updatedAt: "desc" }, include: adjInclude });
      return ok(request, {
        adjustments: rows.map((a) => ({
          id: a.id,
          title: a.title,
          status: a.status,
          garment: a.garment ? { id: a.garment.id, name: a.garment.name } : null,
          fitting: a.fitting ? { id: a.fitting.id, title: a.fitting.title } : null,
          created_at: a.createdAt.toISOString(),
          updated_at: a.updatedAt.toISOString(),
          description: a.description.slice(0, 200),
          attachment_count: a.attachments.length,
          needs_response: needsDesigner(a),
        })),
      });
    });

    async function ownedAdjustment(request: FastifyRequest, orderId: string) {
      const { adjustmentId } = parse(z.object({ adjustmentId: id }), request.params);
      const a = await db.adjustment.findFirst({ where: { id: adjustmentId, orderId }, include: adjInclude });
      if (!a) throw new AppError("RESOURCE_NOT_FOUND", "Adjustment request not found.");
      return a;
    }

    app.get("/orders/:orderId/adjustments/:adjustmentId", async (request) => {
      const order = await loadOrder(request);
      return ok(request, { adjustment: adjustmentDetail(order.id, await ownedAdjustment(request, order.id)) });
    });

    /** Status change and/or a reply. The customer's original request is never edited. */
    app.patch("/orders/:orderId/adjustments/:adjustmentId", async (request) => {
      const order = await loadOrder(request, { write: true });
      const a = await ownedAdjustment(request, order.id);
      const body = parse(
        z.object({
          status: z.enum(Object.keys(ADJUSTMENT_TRANSITIONS) as [string, ...string[]]).optional(),
          message: text(4000),
          fitting_id: id.nullish(),
        }),
        request.body,
      );
      const raw = (request.body ?? {}) as Record<string, unknown>;
      const moving = body.status && body.status !== a.status;
      if (moving && !ADJUSTMENT_TRANSITIONS[a.status]!.includes(body.status!)) {
        throw new AppError("CONFLICT", `A request that’s ${a.status.replace(/_/g, " ")} can’t move to ${body.status!.replace(/_/g, " ")}.`);
      }
      if (body.status === "awaiting_clarification" && moving && !body.message) {
        throw new AppError("VALIDATION_ERROR", "Some fields need attention.", { fields: { message: "Write the question for the customer." } });
      }
      if (!moving && !body.message && !("fitting_id" in raw)) throw new AppError("VALIDATION_ERROR", "Some fields need attention.", { fields: { message: "Write a reply or choose a new status." } });
      if (body.fitting_id && !(await db.fitting.count({ where: { id: body.fitting_id, orderId: order.id } }))) {
        throw new AppError("VALIDATION_ERROR", "That fitting isn’t part of this order.");
      }
      await db.$transaction(async (tx) => {
        if (moving || body.message) await tx.adjustmentNote.create({ data: { adjustmentId: a.id, authorType: "designer", body: body.message, status: moving ? body.status : null } });
        await tx.adjustment.update({
          where: { id: a.id },
          data: { status: moving ? body.status : undefined, fittingId: "fitting_id" in raw ? (body.fitting_id ?? null) : undefined, updatedAt: new Date() },
        });
      });
      await log(request, order, moving ? "adjustment.status_changed" : "adjustment.replied", {
        entityType: "Adjustment",
        entityId: a.id,
        summary: !moving ? `replied to “${a.title}”` : body.status === "awaiting_clarification" ? `asked a question about “${a.title}”` : `moved “${a.title}” to ${body.status!.replace(/_/g, " ")}`,
        customerVisible: Boolean(moving || body.message),
        metadata: moving ? { from: a.status, to: body.status } : undefined,
        notify: moving || body.message ? `responded to your adjustment request “${a.title}”` : undefined,
      });
      return ok(request, { adjustment: adjustmentDetail(order.id, await ownedAdjustment(request, order.id)) });
    });

    // ── Fittings (§10) ─────────────────────────────────────────────────────

    const fittingInput = z.object({
      title: required("a title", 80),
      starts_at: z.iso.datetime({ offset: true, error: "Choose a date and time." }),
      location: text(300),
      instructions: text(1000),
      internal_note: text(1000),
      visible: z.boolean().default(true),
      status: z.enum(FITTING_STATUSES).optional(),
      garment_ids: z.array(id).max(20).default([]),
    });
    const fittingInclude = { garments: true } satisfies Prisma.FittingInclude;

    async function checkGarments(orderId: string, ids: string[]) {
      if (!ids.length) return;
      const n = await db.garment.count({ where: { orderId, id: { in: ids } } });
      if (n !== new Set(ids).size) throw new AppError("VALIDATION_ERROR", "One of the garments isn’t part of this order.");
    }

    app.get("/orders/:orderId/fittings", async (request) => {
      const order = await loadOrder(request);
      const rows = await db.fitting.findMany({ where: { orderId: order.id }, orderBy: { startsAt: "asc" }, include: fittingInclude });
      return ok(request, { fittings: rows.map(fittingDetail) });
    });

    app.post("/orders/:orderId/fittings", async (request) => {
      const order = await loadOrder(request, { write: true });
      const body = parse(fittingInput, request.body);
      await checkGarments(order.id, body.garment_ids);
      const f = await db.fitting.create({
        data: {
          orderId: order.id,
          title: body.title,
          startsAt: new Date(body.starts_at),
          location: body.location,
          instructions: body.instructions,
          internalNote: body.internal_note,
          visible: body.visible,
          status: body.status ?? "scheduled",
          garments: { connect: body.garment_ids.map((g) => ({ id: g })) },
        },
        include: fittingInclude,
      });
      await log(request, order, "fitting.created", {
        entityType: "Fitting",
        entityId: f.id,
        summary: `scheduled “${f.title}”`,
        customerVisible: f.visible,
        notify: f.visible ? `scheduled a fitting: ${f.title}` : undefined,
      });
      return ok(request, { fitting: fittingDetail(f) });
    });

    app.patch("/orders/:orderId/fittings/:fittingId", async (request) => {
      const order = await loadOrder(request, { write: true });
      const { fittingId } = parse(z.object({ fittingId: id }), request.params);
      const f = await db.fitting.findFirst({ where: { id: fittingId, orderId: order.id }, include: fittingInclude });
      if (!f) throw new AppError("RESOURCE_NOT_FOUND", "Fitting not found.");
      const body = parse(fittingInput.partial(), request.body);
      const raw = (request.body ?? {}) as Record<string, unknown>;
      const has = (k: string) => k in raw;
      if (body.garment_ids) await checkGarments(order.id, body.garment_ids);
      const updated = await db.fitting.update({
        where: { id: f.id },
        data: {
          title: body.title,
          startsAt: body.starts_at ? new Date(body.starts_at) : undefined,
          location: has("location") ? body.location : undefined,
          instructions: has("instructions") ? body.instructions : undefined,
          internalNote: has("internal_note") ? body.internal_note : undefined,
          visible: body.visible,
          status: body.status,
          garments: body.garment_ids ? { set: body.garment_ids.map((g) => ({ id: g })) } : undefined,
        },
        include: fittingInclude,
      });
      // "Material" = something the customer sees changed (§10.2).
      const material =
        updated.visible &&
        (updated.startsAt.getTime() !== f.startsAt.getTime() || updated.location !== f.location || updated.instructions !== f.instructions || updated.status !== f.status || updated.title !== f.title || !f.visible);
      await log(request, order, updated.status !== f.status ? "fitting.status_changed" : "fitting.updated", {
        entityType: "Fitting",
        entityId: f.id,
        summary: updated.status !== f.status ? `marked “${updated.title}” ${updated.status}` : `updated “${updated.title}”`,
        customerVisible: updated.visible,
        notify: material ? (updated.status === "cancelled" ? `cancelled the fitting: ${updated.title}` : `updated your fitting: ${updated.title}`) : undefined,
      });
      return ok(request, { fitting: fittingDetail(updated) });
    });

    // ── Payments (§11) ─────────────────────────────────────────────────────

    async function paymentsView(orderId: string) {
      const o = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { payments: { orderBy: [{ receivedAt: "asc" }, { createdAt: "asc" }] }, garments: { where: { archivedAt: null }, orderBy: { position: "asc" } }, business: true } });
      return {
        currency: o.currency ?? o.business.currency,
        deposit_due: iso(o.depositDueDate),
        summary: paymentSummary(o),
        breakdown: o.garments.filter((g) => g.price != null).map((g) => ({ name: g.name, quantity: g.quantity, amount: g.price! * g.quantity })),
        payments: o.payments.map((p) => ({
          id: p.id,
          amount: p.amount,
          kind: p.kind,
          method: p.method,
          reference: p.reference,
          note: p.note,
          received_at: iso(p.receivedAt),
          corrects_id: p.correctsId,
          recorded_at: p.createdAt.toISOString(),
        })),
      };
    }

    app.get("/orders/:orderId/payments", async (request) => {
      const order = await loadOrder(request);
      return ok(request, await paymentsView(order.id));
    });

    app.put("/orders/:orderId/pricing", async (request) => {
      const order = await loadOrder(request, { write: true });
      const body = parse(
        z.object({ currency: z.enum(CURRENCIES), total: money.nullable(), deposit_required: money.nullable(), deposit_due: dateField }),
        request.body,
      );
      if (body.total != null && body.deposit_required != null && body.deposit_required > body.total) {
        throw new AppError("VALIDATION_ERROR", "Some fields need attention.", { fields: { deposit_required: "The deposit can’t be more than the total." } });
      }
      await db.order.update({ where: { id: order.id }, data: { currency: body.currency, totalPrice: body.total, depositRequired: body.deposit_required, depositDueDate: body.deposit_due } });
      await log(request, order, "pricing.updated", {
        entityType: "Order",
        summary: "updated the order price",
        customerVisible: true,
        metadata: { from: order.totalPrice, to: body.total, currency: body.currency },
      });
      return ok(request, await paymentsView(order.id));
    });

    const paymentDate = z.string({ error: "Add the date." }).regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Add the date." });

    app.post("/orders/:orderId/payments", async (request) => {
      const order = await loadOrder(request, { write: true });
      const body = parse(
        z.object({
          amount: money.refine((v) => v > 0, { error: "Enter an amount above zero." }),
          received_at: paymentDate,
          method: z.enum(PAYMENT_METHODS as [string, ...string[]], { error: "Choose how it was paid." }),
          reference: text(120),
          note: text(300),
          client_key: clientKey,
        }),
        request.body,
      );
      const dup = await db.payment.findUnique({ where: { orderId_clientKey: { orderId: order.id, clientKey: body.client_key } } });
      if (!dup) {
        const p = await db.payment.create({
          data: { orderId: order.id, amount: body.amount, receivedAt: new Date(`${body.received_at}T00:00:00.000Z`), method: body.method, reference: body.reference, note: body.note, clientKey: body.client_key },
        });
        await log(request, order, "payment.recorded", { entityType: "Payment", entityId: p.id, summary: "recorded a payment", customerVisible: true, metadata: { amount: p.amount } });
      }
      return ok(request, await paymentsView(order.id));
    });

    /** Corrections and refunds are new records linked to the original; history is never edited. */
    app.post("/orders/:orderId/payments/:paymentId/corrections", async (request) => {
      const order = await loadOrder(request, { write: true });
      const { paymentId } = parse(z.object({ paymentId: id }), request.params);
      const original = await db.payment.findFirst({ where: { id: paymentId, orderId: order.id } });
      if (!original) throw new AppError("RESOURCE_NOT_FOUND", "Payment not found.");
      const body = parse(
        z.object({
          kind: z.enum(["correction", "refund"]),
          /** Signed for corrections (−/+), positive for refunds (stored as money going back). */
          amount: z.number({ error: "Enter an amount." }).int().min(-1_000_000_000_000).max(1_000_000_000_000).refine((v) => v !== 0, { error: "Enter an amount that isn’t zero." }),
          received_at: paymentDate,
          reason: z.string({ error: "Say why this is being corrected." }).trim().min(1, { error: "Say why this is being corrected." }).max(300),
          client_key: clientKey,
        }),
        request.body,
      );
      if (body.kind === "refund" && body.amount < 0) throw new AppError("VALIDATION_ERROR", "Some fields need attention.", { fields: { amount: "Enter the refunded amount as a positive number." } });
      const dup = await db.payment.findUnique({ where: { orderId_clientKey: { orderId: order.id, clientKey: body.client_key } } });
      if (!dup) {
        const amount = body.kind === "refund" ? -body.amount : body.amount;
        const p = await db.payment.create({
          data: {
            orderId: order.id,
            amount,
            kind: body.kind,
            correctsId: original.id,
            receivedAt: new Date(`${body.received_at}T00:00:00.000Z`),
            method: original.method,
            note: body.reason,
            clientKey: body.client_key,
          },
        });
        await log(request, order, body.kind === "refund" ? "payment.refunded" : "payment.corrected", {
          entityType: "Payment",
          entityId: p.id,
          summary: body.kind === "refund" ? "recorded a refund" : "recorded a payment correction",
          customerVisible: true,
          metadata: { amount, corrects: original.id },
        });
      }
      return ok(request, await paymentsView(order.id));
    });

    // ── Collection & delivery (§12) ────────────────────────────────────────

    async function fulfillmentView(orderId: string) {
      const o = await db.order.findUniqueOrThrow({ where: { id: orderId } });
      const issues = await db.fulfillmentIssue.findMany({ where: { orderId }, orderBy: { createdAt: "desc" }, include: { attachments: true } });
      return {
        method: o.fulfillmentMethod,
        status: o.fulfillmentStatus,
        date: iso(o.fulfillmentDate),
        window: o.fulfillmentWindow,
        address: o.fulfillmentAddress,
        address_visible: o.fulfillmentAddressVisible,
        instructions: o.fulfillmentInstructions,
        tracking_reference: o.trackingReference,
        receipt_confirmed_at: stamp(o.receiptConfirmedAt),
        open_issues: issues.filter((i) => i.status === "open").length,
        issues: issues.map((i) => ({
          id: i.id,
          description: i.description,
          status: i.status,
          resolution: i.resolution,
          resolved_at: stamp(i.resolvedAt),
          created_at: i.createdAt.toISOString(),
          attachments: i.attachments.map((a) => attachmentView(orderId, a)),
        })),
      };
    }

    app.get("/orders/:orderId/fulfillment", async (request) => {
      const order = await loadOrder(request);
      return ok(request, { fulfillment: await fulfillmentView(order.id) });
    });

    app.put("/orders/:orderId/fulfillment", async (request) => {
      const order = await loadOrder(request, { write: true });
      const body = parse(
        z.object({
          method: z.enum(["collection", "delivery"]).nullable(),
          status: z.enum(FULFILLMENT_STATUSES),
          date: dateField,
          window: text(60),
          address: text(500),
          address_visible: z.boolean(),
          instructions: text(1000),
          tracking_reference: text(120),
        }),
        request.body,
      );
      if (body.status !== "not_ready" && !body.method) throw new AppError("VALIDATION_ERROR", "Some fields need attention.", { fields: { method: "Choose collection or delivery first." } });
      await db.order.update({
        where: { id: order.id },
        data: {
          fulfillmentMethod: body.method,
          fulfillmentStatus: body.status,
          fulfillmentDate: body.date,
          fulfillmentWindow: body.window,
          fulfillmentAddress: body.address,
          fulfillmentAddressVisible: body.address_visible,
          fulfillmentInstructions: body.instructions,
          trackingReference: body.tracking_reference,
        },
      });
      const statusChanged = body.status !== order.fulfillmentStatus;
      const label: Record<string, string> = { ready: "your order is ready", out_for_delivery: "your order is out for delivery", delivered: "marked your order delivered", not_ready: "updated your collection details" };
      await log(request, order, statusChanged ? "fulfillment.status_changed" : "fulfillment.updated", {
        entityType: "Order",
        summary: statusChanged ? `set collection/delivery to ${body.status.replace(/_/g, " ")}` : "updated collection/delivery details",
        customerVisible: true,
        metadata: statusChanged ? { from: order.fulfillmentStatus, to: body.status } : undefined,
        notify: statusChanged ? (body.status === "delivered" ? "marked your order delivered" : `let you know ${label[body.status]}`) : "updated your collection/delivery details",
      });
      return ok(request, { fulfillment: await fulfillmentView(order.id) });
    });

    app.post("/orders/:orderId/fulfillment/issues/:issueId/resolve", async (request) => {
      const order = await loadOrder(request, { write: true });
      const { issueId } = parse(z.object({ issueId: id }), request.params);
      const issue = await db.fulfillmentIssue.findFirst({ where: { id: issueId, orderId: order.id } });
      if (!issue) throw new AppError("RESOURCE_NOT_FOUND", "Issue not found.");
      const { resolution } = parse(z.object({ resolution: z.string({ error: "Say how it was resolved." }).trim().min(1, { error: "Say how it was resolved." }).max(2000) }), request.body);
      if (issue.status !== "resolved") {
        await db.fulfillmentIssue.update({ where: { id: issue.id }, data: { status: "resolved", resolution, resolvedAt: new Date() } });
        await log(request, order, "fulfillment.issue_resolved", { entityType: "FulfillmentIssue", entityId: issue.id, summary: "resolved a reported problem", customerVisible: true, notify: "responded to the problem you reported" });
      }
      return ok(request, { fulfillment: await fulfillmentView(order.id) });
    });

    // ── Activity (§13) ─────────────────────────────────────────────────────

    app.get("/orders/:orderId/activity", async (request) => {
      const order = await loadOrder(request);
      const q = parse(z.object({ before: z.iso.datetime().optional(), limit: z.coerce.number().int().min(1).max(100).default(40) }), request.query);
      const rows = await db.activityEvent.findMany({
        where: { orderId: order.id, ...(q.before ? { createdAt: { lt: new Date(q.before) } } : {}) },
        orderBy: { createdAt: "desc" },
        take: q.limit + 1,
      });
      const page = rows.slice(0, q.limit);
      const names = await actorNames(order, page);
      return ok(request, { events: page.map((e) => eventView(e, names)), has_more: rows.length > q.limit });
    });

    // ── Customer access (§14) ──────────────────────────────────────────────

    async function accessState(orderId: string) {
      const tokens = await db.customerAccessToken.findMany({ where: { orderId }, orderBy: { createdAt: "desc" } });
      const active = tokens.find((t) => t.status === "active" && (!t.expiresAt || t.expiresAt > new Date())) ?? null;
      const order = await db.order.findUniqueOrThrow({ where: { id: orderId } });
      const state = active ? (order.invitationStatus === "sent" ? "invited" : "link_active") : tokens.length ? (tokens[0]!.status === "revoked" ? "revoked" : "expired") : "not_invited";
      return {
        active: Boolean(active),
        state,
        invitation_status: order.invitationStatus,
        invitation_sent_at: stamp(order.invitationSentAt),
        link_created_at: stamp(active?.createdAt),
        link_expires_at: stamp(active?.expiresAt),
        last_opened_at: stamp(active?.lastUsedAt),
        revoked_at: !active && tokens[0] ? stamp(tokens[0].revokedAt) : null,
      };
    }

    app.get("/orders/:orderId/customer-access", async (request) => {
      const order = await loadOrder(request);
      return ok(request, { access: { ...(await accessState(order.id)), email: order.customer.email } });
    });

    /** Issue a fresh link (revoking any old one) and optionally email it. Only the hash is stored. */
    async function issueLink(request: FastifyRequest, order: LoadedOrder, opts: { email: boolean; message?: string | null; eventType: string; summary: string }) {
      if (order.status !== "active" && order.status !== "completed") throw new AppError("CONFLICT", "Only active or completed orders can be shared with the customer.");
      const token = randomToken();
      const expiresAt = env.CUSTOMER_LINK_EXPIRY_DAYS ? new Date(Date.now() + env.CUSTOMER_LINK_EXPIRY_DAYS * 86_400_000) : null;
      await db.$transaction(async (tx) => {
        await revokeOrderAccess(tx, order.id);
        await tx.customerAccessToken.create({ data: { tokenHash: hashToken(token), orderId: order.id, customerId: order.customerId, expiresAt } });
      });
      const url = `${env.WEB_ORIGIN}/access#${token}`;
      let emailed = false;
      if (opts.email) {
        const awaiting = await db.orderFile.count({ where: { orderId: order.id, approvalStatus: "awaiting" } });
        try {
          await mailer.send({
            kind: "customer_invitation",
            to: order.customer.email,
            url,
            businessName: order.business.displayName || order.business.name,
            orderReference: order.reference,
            customerName: order.customer.firstName,
            orderTitle: order.title ?? order.reference,
            message: opts.message ?? null,
            approvals: awaiting,
          });
          emailed = true;
          await db.order.update({ where: { id: order.id }, data: { invitationStatus: "sent", invitationSentAt: new Date() } });
        } catch (err) {
          console.error("invitation email failed", { orderId: order.id, err });
          await db.order.update({ where: { id: order.id }, data: { invitationStatus: "failed" } });
        }
      } else {
        await db.order.update({ where: { id: order.id }, data: { invitationStatus: "not_sent" } });
      }
      await log(request, order, opts.eventType, { entityType: "CustomerAccessToken", summary: opts.summary, metadata: { emailed } });
      return { url, emailed };
    }

    const linkLimit = { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };

    app.post("/orders/:orderId/customer-access/invitations", linkLimit, async (request) => {
      const order = await loadOrder(request);
      const { message } = parse(z.object({ message: text(1000) }), request.body);
      if ((await accessState(order.id)).active) throw new AppError("CONFLICT", "The customer already has an active link. Resend or regenerate it instead.");
      const { emailed } = await issueLink(request, order, { email: true, message, eventType: "customer_access.invited", summary: `invited ${order.customer.firstName} to the order` });
      if (!emailed) throw new AppError("INTERNAL_ERROR", "The link was created but the email couldn’t be sent. Try resending.");
      return ok(request, { access: { ...(await accessState(order.id)), email: order.customer.email } });
    });

    /** Links are stored hashed, so a resend emails a fresh link and retires the old one. */
    app.post("/orders/:orderId/customer-access/resend", linkLimit, async (request) => {
      const order = await loadOrder(request);
      const { message } = parse(z.object({ message: text(1000) }), request.body);
      const { emailed } = await issueLink(request, order, { email: true, message, eventType: "customer_access.resent", summary: `resent the order link to ${order.customer.firstName}` });
      if (!emailed) throw new AppError("INTERNAL_ERROR", "The email couldn’t be sent. Please try again.");
      return ok(request, { access: { ...(await accessState(order.id)), email: order.customer.email } });
    });

    /** New link; the old one stops working immediately. Returned once when not emailed, so it can be shared by hand. */
    app.post("/orders/:orderId/customer-access/regenerate", linkLimit, async (request) => {
      const order = await loadOrder(request);
      const { send_email } = parse(z.object({ send_email: z.boolean().default(false) }), request.body);
      const { url, emailed } = await issueLink(request, order, { email: send_email, eventType: "customer_access.link_regenerated", summary: "generated a new customer link" });
      return ok(request, { access: { ...(await accessState(order.id)), email: order.customer.email }, url: send_email ? null : url, emailed });
    });

    app.post("/orders/:orderId/customer-access/revoke", async (request) => {
      const order = await loadOrder(request);
      await db.$transaction((tx) => revokeOrderAccess(tx, order.id));
      await log(request, order, "customer_access.link_revoked", { entityType: "CustomerAccessToken", summary: "turned off the customer’s link" });
      return ok(request, { access: { ...(await accessState(order.id)), email: order.customer.email } });
    });

    /**
     * Designer preview of the portal. It's a read-only portal session with no
     * customer link: the portal API filters it exactly as for the customer and
     * refuses every action.
     */
    app.post("/orders/:orderId/portal-preview", async (request, reply) => {
      const order = await loadOrder(request);
      if (order.status === "draft") throw new AppError("CONFLICT", "Publish the order to preview the customer portal.");
      const token = randomToken();
      const ttl = 30 * 60 * 1000;
      await db.customerPortalSession.create({ data: { tokenHash: hashToken(token), expiresAt: new Date(Date.now() + Math.min(ttl, AUTH.PORTAL_SESSION_TTL_MS)), orderId: order.id, preview: true } });
      reply.setCookie(COOKIES.PORTAL, token, cookieOptions(env, ttl));
      await audit(db, { eventType: "customer_access.preview_opened", actorType: "user", actorId: request.user!.userId, businessId: order.businessId, orderId: order.id, metadata: { summary: "previewed the customer portal" } });
      return ok(request, { url: "/portal" });
    });

    // ── Shared queries ─────────────────────────────────────────────────────

    async function respondHeader(request: FastifyRequest, orderId: string) {
      const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { customer: true, business: true } });
      const [garments, payments, access, badges] = await Promise.all([
        db.garment.count({ where: { orderId, archivedAt: null } }),
        db.payment.findMany({ where: { orderId } }),
        accessState(orderId),
        sectionBadges(order),
      ]);
      return ok(request, { order: headerView(order, garments, paymentSummary({ ...order, payments }), access.state, badges) });
    }

    async function sectionBadges(order: Order) {
      const [messages, changes, adjustments, issues] = await Promise.all([
        db.message.count({ where: { orderId: order.id, senderType: "customer", ...(order.designerReadMessagesAt ? { createdAt: { gt: order.designerReadMessagesAt } } : {}) } }),
        db.orderFile.count({ where: { orderId: order.id, approvalStatus: "changes_requested" } }),
        db.adjustment.findMany({ where: { orderId: order.id }, include: { notes: { orderBy: { createdAt: "desc" }, take: 1 } } }),
        db.fulfillmentIssue.count({ where: { orderId: order.id, status: "open" } }),
      ]);
      return { conversations: messages, designs: changes, adjustments: adjustments.filter(needsDesigner).length, fulfillment: issues };
    }

    async function productionView(orderId: string) {
      const stages = await db.productionStage.findMany({ where: { orderId }, orderBy: { position: "asc" } });
      const today = startOfToday();
      return {
        // Designer progress counts every applicable stage; the customer's counts only visible ones.
        progress: productionProgress(stages.map((s) => ({ ...s, visible: true }))),
        customer_progress: productionProgress(stages),
        stages: stages.map((s) => ({
          id: s.id,
          position: s.position,
          name: s.name,
          description: s.description,
          status: s.status,
          overdue: isOverdue(s, today),
          expected_date: iso(s.expectedDate),
          completed_at: iso(s.completedAt),
          visible: s.visible,
          note: s.note,
          customer_update: s.customerUpdate,
          hold_reason: s.holdReason,
        })),
      };
    }

    async function actorNames(order: LoadedOrder, events: Array<{ actorType: string; actorId: string | null }>) {
      const userIds = [...new Set(events.filter((e) => e.actorType === "user" && e.actorId).map((e) => e.actorId!))];
      const users = userIds.length ? await db.user.findMany({ where: { id: { in: userIds }, businessId: order.businessId } }) : [];
      const names = new Map<string, string>(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim()]));
      names.set(order.customerId, fullName(order.customer));
      return names;
    }
  };
}

// ── Pure helpers & views ──────────────────────────────────────────────────

function needsDesigner(a: { status: string; notes: Array<{ authorType: string; createdAt: Date }> }) {
  if (CLOSED_ADJUSTMENTS.includes(a.status)) return false;
  if (a.status === "submitted") return true;
  // The customer had the last word (answered a question or added detail).
  const latest = a.notes.reduce<(typeof a.notes)[number] | null>((m, n) => (!m || n.createdAt > m.createdAt ? n : m), null);
  return latest?.authorType === "customer";
}

function isOverdue(s: { status: string; expectedDate: Date | null }, today: Date) {
  return s.status !== "completed" && s.status !== "skipped" && Boolean(s.expectedDate && s.expectedDate < today);
}

function cleanNote(header: string | string[] | undefined) {
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) return null;
  let v = raw;
  try {
    v = decodeURIComponent(raw);
  } catch {
    /* keep raw */
  }
  return v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 1000) || null;
}

function sendFile(reply: import("fastify").FastifyReply, bytes: Buffer, mime: string, name: string) {
  reply
    .header("Content-Type", mime)
    .header("Content-Disposition", `inline; filename="${name.replace(/[^\w.-]/g, "_")}"`)
    .header("Content-Security-Policy", "default-src 'none'; sandbox");
  return reply.send(bytes);
}

const fileUrl = (orderId: string, f: { id: string; version: number }) => `/api/v1/orders/${orderId}/files/${f.id}/content?v=${f.version}`;
const firstImage = (orderId: string, files: Array<{ id: string; version: number; kind: string }>) => {
  const f = files.find((x) => x.kind === "image");
  return f ? fileUrl(orderId, f) : null;
};

function headerView(
  o: Order & { customer: { id: string; firstName: string; lastName: string | null; email: string; phone: string | null; archivedAt: Date | null }; business: { currency: string } },
  garmentCount: number,
  payments: ReturnType<typeof paymentSummary>,
  access: string,
  badges: Record<string, number>,
) {
  return {
    id: o.id,
    reference: o.reference,
    title: o.title,
    status: o.status,
    occasion: o.occasion,
    description: o.description,
    created_at: o.createdAt.toISOString(),
    published_at: stamp(o.publishedAt),
    updated_at: o.updatedAt.toISOString(),
    expected_completion: iso(o.expectedCompletion),
    archived_at: stamp(o.archivedAt),
    completed_at: stamp(o.completedAt),
    currency: o.currency ?? o.business.currency,
    garment_count: garmentCount,
    payments,
    access,
    badges,
    read_only: o.status === "archived" || o.status === "draft",
    customer: {
      id: o.customer.id,
      name: fullName(o.customer),
      email: o.customer.email,
      phone: splitPhone(o.customer.phone),
      archived: Boolean(o.customer.archivedAt),
    },
  };
}

function garmentBase(g: { id: string; name: string; category: string; type: string; quantity: number; price: number | null; description: string | null; archivedAt: Date | null; createdAt: Date; updatedAt: Date }) {
  return {
    id: g.id,
    name: g.name,
    category: g.category,
    type: g.type,
    quantity: g.quantity,
    price: g.price,
    description: g.description,
    archived_at: stamp(g.archivedAt),
    created_at: g.createdAt.toISOString(),
    updated_at: g.updatedAt.toISOString(),
  };
}

function measurementView(p: { id: string; version: number; values: string; unit: string; notes: string | null; createdAt: Date } | null, shared: boolean) {
  return {
    shared,
    profile: p ? { id: p.id, version: p.version, values: JSON.parse(p.values) as Record<string, number>, unit: p.unit, notes: p.notes, created_at: p.createdAt.toISOString() } : null,
  };
}

/** Review status as the designer sees it (PRD §6.1). */
function reviewStatus(f: { visibility: string; approvalStatus: string | null; approvalRequested: boolean }) {
  if (f.approvalStatus) return f.approvalStatus; // awaiting | approved | changes_requested
  return f.visibility === "customer" ? "shared" : "draft";
}

function designSummary(orderId: string, f: { id: string; title: string; kind: string; version: number; visibility: string; approvalStatus: string | null; approvalRequested: boolean; createdAt: Date; updatedAt: Date; mime: string }) {
  return {
    id: f.id,
    title: f.title,
    kind: f.kind,
    mime: f.mime,
    version: f.version,
    visibility: f.visibility,
    status: reviewStatus(f),
    url: fileUrl(orderId, f),
    created_at: f.createdAt.toISOString(),
    updated_at: f.updatedAt.toISOString(),
  };
}

type DesignFull = Prisma.OrderFileGetPayload<{ include: { garment: true; versions: true; responses: { include: { attachments: true } } } }>;

function designDetail(orderId: string, f: DesignFull) {
  const approvals = f.responses.filter((r) => r.kind === "approval");
  return {
    ...designSummary(orderId, f),
    description: f.description,
    designer_note: f.designerNote,
    internal_note: f.internalNote,
    file_name: f.fileName,
    garment: f.garment ? { id: f.garment.id, name: f.garment.name } : null,
    // Each version is its own record; approval belongs to exactly one version.
    // Files from before version history existed get their current version listed.
    versions: (f.versions.length ? f.versions : [{ version: f.version, fileName: f.fileName, mime: f.mime, size: f.size, note: f.designerNote, createdAt: f.updatedAt }]).map((v) => {
      const approval = approvals.find((a) => a.version === v.version);
      const superseded = v.version < f.version;
      return {
        version: v.version,
        file_name: v.fileName,
        mime: v.mime,
        size: v.size,
        note: v.note,
        created_at: v.createdAt.toISOString(),
        url: `/api/v1/orders/${orderId}/designs/${f.id}/versions/${v.version}/content`,
        approved_at: stamp(approval?.createdAt),
        state: approval ? "approved" : superseded ? "superseded" : reviewStatus(f),
      };
    }),
    responses: f.responses.map((r) => ({
      id: r.id,
      kind: r.kind,
      version: r.version,
      body: r.body,
      affected_area: r.affectedArea,
      created_at: r.createdAt.toISOString(),
      attachments: r.attachments.map((a) => attachmentView(orderId, a)),
    })),
  };
}

function fittingView(f: { id: string; title: string; startsAt: Date; location: string | null; status: string }) {
  return { id: f.id, title: f.title, starts_at: f.startsAt.toISOString(), location: f.location, status: f.status };
}

function fittingDetail(f: Prisma.FittingGetPayload<{ include: { garments: true } }>) {
  return {
    ...fittingView(f),
    instructions: f.instructions,
    internal_note: f.internalNote,
    visible: f.visible,
    garments: f.garments.map((g) => ({ id: g.id, name: g.name })),
    updated_at: f.updatedAt.toISOString(),
  };
}

function attachmentView(orderId: string, a: { id: string; fileName: string; mime: string; size: number; uploadedBy: string }) {
  return { id: a.id, file_name: a.fileName, mime: a.mime, size: a.size, uploaded_by: a.uploadedBy, url: `/api/v1/orders/${orderId}/attachments/${a.id}` };
}

const messageInclude = { attachments: true, replyTo: { select: { id: true, senderType: true, senderName: true, body: true } } } satisfies Prisma.MessageInclude;

function messageView(orderId: string, m: Prisma.MessageGetPayload<{ include: typeof messageInclude }>) {
  return {
    id: m.id,
    sender: m.senderType,
    sender_name: m.senderName,
    body: m.body,
    client_key: m.clientKey,
    created_at: m.createdAt.toISOString(),
    attachments: m.attachments.map((a) => attachmentView(orderId, a)),
    reply_to: m.replyTo ? { id: m.replyTo.id, sender: m.replyTo.senderType, sender_name: m.replyTo.senderName, body: m.replyTo.body.slice(0, 160) } : null,
  };
}

function adjustmentDetail(orderId: string, a: Prisma.AdjustmentGetPayload<{ include: { garment: true; fitting: true; notes: true; attachments: true } }>) {
  return {
    id: a.id,
    title: a.title,
    description: a.description,
    status: a.status,
    garment: a.garment ? { id: a.garment.id, name: a.garment.name } : null,
    fitting: a.fitting ? { id: a.fitting.id, title: a.fitting.title, starts_at: a.fitting.startsAt.toISOString() } : null,
    created_at: a.createdAt.toISOString(),
    updated_at: a.updatedAt.toISOString(),
    needs_response: needsDesigner(a),
    allowed_statuses: ADJUSTMENT_TRANSITIONS[a.status] ?? [],
    notes: a.notes.map((n) => ({ id: n.id, author: n.authorType, body: n.body, status: n.status, created_at: n.createdAt.toISOString() })),
    attachments: a.attachments.map((x) => attachmentView(orderId, x)),
  };
}
