import type { Business, Prisma } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Deps } from "../app.js";
import { requirePortal } from "../customer-access/routes.js";
import { audit } from "../lib/audit.js";
import { randomToken } from "../lib/crypto.js";
import { AppError } from "../lib/errors.js";
import { ok, parse } from "../lib/http.js";
import { wantsEmail } from "../settings/notifications.js";
import type { Storage } from "../lib/storage.js";
import { ORDER_FILE } from "../orders/catalog.js";
import { paymentSummary } from "../orders/flow.js";
import { sniffImage } from "../workspace/options.js";
import { commentInput, contextQuery, createComment, listThreads, resolveContext, threadView } from "../messaging/comments.js";

/**
 * Customer portal (PRD FE-02 … FE-12, BE-02 … BE-12).
 *
 * Every route runs behind requirePortal, so the order comes from the
 * HttpOnly portal session — never from the client. Every query is scoped
 * to that order and filtered to customer-visible data on the server:
 * business-only files, designer notes, hidden/skipped stages, private
 * measurements and internal payment notes are never returned.
 */
export function portalRoutes({ db, mailer, env, storage }: Deps & { storage: Storage }) {
  return async function (app: FastifyInstance) {
    app.addHook("preHandler", requirePortal(db));
    // Sections the designer hasn't shared on this order are refused on the server (Settings → Customer portal).
    app.addHook("preHandler", async (request) => {
      const url = request.routeOptions.url ?? "";
      const section = SECTION_ROUTES.find(([prefix]) => url.startsWith(prefix))?.[1];
      if (!section) return;
      const order = await db.order.findUniqueOrThrow({ where: { id: request.portal!.orderId }, select: { showDesigns: true, showProduction: true, showPayments: true, showCollection: true } });
      if (!order[section]) throw new AppError("RESOURCE_NOT_FOUND", "This part of your order isn’t shared yet.");
    });
    app.addContentTypeParser([...ORDER_FILE.TYPES], { parseAs: "buffer", bodyLimit: ORDER_FILE.MAX_BYTES }, (_req, body, done) => done(null, body));

    const orderId = (r: FastifyRequest) => r.portal!.orderId;
    const loadOrder = (r: FastifyRequest) =>
      db.order.findUniqueOrThrow({ where: { id: orderId(r) }, include: { customer: true, business: true } });

    // ── Overview (BE-02) ─────────────────────────────────────────────────
    app.get("/customer-portal", async (request) => {
      const id = orderId(request);
      const [order, garments, files, stages, fittings, messages, adjustments, payments] = await Promise.all([
        loadOrder(request),
        db.garment.findMany({ where: { orderId: id, archivedAt: null }, orderBy: { position: "asc" } }),
        db.orderFile.findMany({ where: { orderId: id, visibility: "customer" }, orderBy: { createdAt: "asc" } }),
        db.productionStage.findMany({ where: { orderId: id }, orderBy: { position: "asc" } }),
        db.fitting.findMany({ where: { orderId: id, visible: true, status: "scheduled", startsAt: { gte: new Date() }, order: { showFittings: true } }, orderBy: { startsAt: "asc" }, take: 3 }),
        db.message.findMany({ where: { orderId: id }, orderBy: { createdAt: "desc" }, take: 20 }),
        db.adjustment.findMany({ where: { orderId: id }, orderBy: { updatedAt: "desc" } }),
        db.payment.findMany({ where: { orderId: id }, orderBy: { receivedAt: "desc" } }),
      ]);
      const sections = sectionsView(order);
      const designs = sections.designs ? files.filter((f) => f.kind === "image") : [];
      const awaiting = designs.filter((f) => f.approvalStatus === "awaiting");
      const unread = messages.filter((m) => m.senderType === "designer" && (!order.customerReadMessagesAt || m.createdAt > order.customerReadMessagesAt));
      const clarify = adjustments.filter((a) => a.status === "awaiting_clarification");
      const progress = productionProgress(stages);

      const pending: Array<{ type: string; title: string; detail: string; href: string }> = [];
      for (const d of awaiting) {
        const g = garments.find((x) => x.id === d.garmentId);
        pending.push({ type: "design_approval", title: "Your design is ready for approval", detail: [`${d.title} v${d.version}`, g?.name].filter(Boolean).join(" · "), href: `/portal/designs/${d.id}` });
      }
      for (const a of clarify) pending.push({ type: "adjustment_clarification", title: "Your designer has a question", detail: a.title, href: `/portal/adjustments/${a.id}` });
      if (unread.length) pending.push({ type: "messages", title: `${unread.length} new message${unread.length === 1 ? "" : "s"}`, detail: `From ${order.business.displayName || order.business.name}`, href: "/portal/conversations" });
      if (sections.collection && ["ready", "out_for_delivery", "delivered"].includes(order.fulfillmentStatus) && !order.receiptConfirmedAt) {
        pending.push({ type: "confirm_receipt", title: order.fulfillmentMethod === "delivery" ? "Confirm you received your order" : "Your garments are ready", detail: "Let your designer know once you have them", href: "/portal/collection" });
      }

      // Recent customer-visible activity, built from customer-visible data only.
      const activity: Array<{ label: string; at: Date }> = [];
      if (order.publishedAt) activity.push({ label: "Your order was created", at: order.publishedAt });
      for (const d of designs) activity.push({ label: d.version > 1 ? `A new version of “${d.title}” was shared` : `Design “${d.title}” was shared`, at: d.updatedAt });
      if (sections.production) for (const s of stages) if (s.visible && s.status === "completed" && s.completedAt) activity.push({ label: `${s.name} completed`, at: s.completedAt });
      if (sections.payments) for (const p of payments.slice(0, 3)) activity.push({ label: "A payment was recorded", at: p.receivedAt });
      if (order.receiptConfirmedAt) activity.push({ label: "You confirmed receipt", at: order.receiptConfirmedAt });
      activity.sort((a, b) => b.at.getTime() - a.at.getTime());

      const cover = designs.find((d) => d.approvalStatus === "awaiting") ?? designs[designs.length - 1] ?? null;
      const coverGarment = cover?.garmentId ? garments.find((g) => g.id === cover.garmentId) : garments[0];

      return ok(request, {
        business: businessView(order.business),
        customer: { first_name: order.customer.firstName },
        welcome: order.business.portalWelcome ? order.business.portalWelcome.replace(/\{first name\}/gi, order.customer.firstName) : null,
        sections,
        order: {
          reference: order.reference,
          title: order.title,
          occasion: order.occasion,
          order_date: iso(order.publishedAt ?? order.createdAt),
          expected_completion: iso(order.expectedCompletion),
          garment_count: garments.length,
          status: customerStatus(order, awaiting.length, stages),
        },
        progress: sections.production ? progress : null,
        upcoming_fittings: fittings.map(fittingView),
        pending_actions: pending,
        recent_activity: activity.slice(0, 5).map((a) => ({ label: a.label, at: a.at.toISOString() })),
        featured: coverGarment
          ? {
              garment: garmentView(coverGarment),
              position: garments.indexOf(coverGarment) + 1,
              design: cover ? designSummary(cover) : null,
              images: designs.filter((d) => d.garmentId === coverGarment.id).slice(0, 4).map((d) => designUrl(d)),
            }
          : null,
        badges: { designs: awaiting.length, conversations: unread.length, adjustments: clarify.length },
      });
    });

    app.get("/customer-portal/logo", async (request, reply) => {
      const order = await db.order.findUniqueOrThrow({ where: { id: orderId(request) }, select: { business: { select: { logo: true, logoMime: true } } } });
      if (!order.business.logo || !order.business.logoMime) throw new AppError("RESOURCE_NOT_FOUND", "No logo.");
      reply.header("Content-Type", order.business.logoMime).header("Content-Security-Policy", "default-src 'none'; sandbox").header("Cache-Control", "private, max-age=300");
      return reply.send(Buffer.from(order.business.logo));
    });

    // ── My order (BE-03) ─────────────────────────────────────────────────
    app.get("/customer-portal/order", async (request) => {
      const id = orderId(request);
      const [order, garments, files, profile] = await Promise.all([
        db.order.findUniqueOrThrow({ where: { id }, include: { stages: true } }),
        db.garment.findMany({ where: { orderId: id, archivedAt: null }, orderBy: { position: "asc" } }),
        db.orderFile.findMany({ where: { orderId: id, visibility: "customer", kind: "image" }, orderBy: { createdAt: "asc" } }),
        db.order.findUniqueOrThrow({ where: { id }, select: { measurementsVisible: true, measurementProfile: true } }),
      ]);
      return ok(request, {
        order: {
          reference: order.reference,
          title: order.title,
          occasion: order.occasion,
          order_date: iso(order.publishedAt ?? order.createdAt),
          expected_completion: iso(order.expectedCompletion),
          status: customerStatus(order, files.filter((f) => f.approvalStatus === "awaiting").length, order.stages),
        },
        garments: garments.map((g) => {
          const own = files.filter((f) => f.garmentId === g.id);
          return { ...garmentView(g), status: garmentStatus(own, order.stages), images: own.map((f) => designUrl(f)) };
        }),
        // Private by default: only sent when the designer shared them (FE-04).
        measurements:
          profile.measurementsVisible && profile.measurementProfile
            ? { version: profile.measurementProfile.version, unit: profile.measurementProfile.unit, values: JSON.parse(profile.measurementProfile.values) as Record<string, number> }
            : null,
      });
    });

    // ── Designs & approval (BE-04) ───────────────────────────────────────
    const designQuery = (r: FastifyRequest) => ({ orderId: orderId(r), visibility: "customer", kind: "image" });

    app.get("/customer-portal/designs", async (request) => {
      const [files, garments] = await Promise.all([
        db.orderFile.findMany({ where: designQuery(request), orderBy: { updatedAt: "desc" }, include: { responses: { orderBy: { createdAt: "asc" } } } }),
        db.garment.findMany({ where: { orderId: orderId(request), archivedAt: null } }),
      ]);
      return ok(request, { designs: files.map((f) => ({ ...designSummary(f), garment: garments.find((g) => g.id === f.garmentId)?.name ?? null })) });
    });

    async function ownedDesign(request: FastifyRequest) {
      const { designId } = parse(z.object({ designId: z.string().min(1).max(64) }), request.params);
      const file = await db.orderFile.findFirst({ where: { id: designId, ...designQuery(request) }, include: { responses: { orderBy: { createdAt: "asc" }, include: { attachments: true } }, garment: true } });
      // Same answer for "missing" and "not yours / not shared".
      if (!file) throw new AppError("RESOURCE_NOT_FOUND", "Design not found.");
      return file;
    }

    app.get("/customer-portal/designs/:designId", async (request) => {
      const file = await ownedDesign(request);
      return ok(request, { design: designDetail(file) });
    });

    app.get("/customer-portal/designs/:designId/content", async (request, reply) => {
      const file = await ownedDesign(request);
      const bytes = await storage.get(file.storageKey);
      if (!bytes) throw new AppError("RESOURCE_NOT_FOUND", "Design not found.");
      return sendFile(reply, bytes, file.mime);
    });

    const versionField = z.number({ error: "Missing design version." }).int().min(1);

    app.post("/customer-portal/designs/:designId/approve", async (request) => {
      const file = await ownedDesign(request);
      const body = parse(z.object({ version: versionField, confirmed: z.literal(true, { error: "Confirm the approval." }) }), request.body);
      if (body.version !== file.version) throw new AppError("CONFLICT", "A newer version of this design is available. Review it before approving.", { current_version: file.version });
      // Idempotent: approving the same version twice returns the first approval.
      const existing = file.responses.find((r) => r.kind === "approval" && r.version === file.version);
      if (!existing) {
        if (file.approvalStatus !== "awaiting" && file.approvalStatus !== "changes_requested") {
          throw new AppError("CONFLICT", "This design isn’t waiting for approval.");
        }
        await db.$transaction([
          db.designResponse.create({ data: { orderId: file.orderId, fileId: file.id, kind: "approval", version: file.version } }),
          db.orderFile.update({ where: { id: file.id }, data: { approvalStatus: "approved" } }),
        ]);
        await record(request, "design.approved", file.id, `approved “${file.title}” v${file.version}`);
      }
      return ok(request, { design: designDetail(await ownedDesign(request)) });
    });

    app.post("/customer-portal/designs/:designId/change-requests", async (request) => {
      const file = await ownedDesign(request);
      const body = parse(
        z.object({
          version: versionField,
          description: longText("Describe the change you’d like."),
          affected_area: z.string().trim().max(60).nullish(),
          attachment_ids: attachmentIds,
        }),
        request.body,
      );
      if (body.version !== file.version) throw new AppError("CONFLICT", "A newer version of this design is available.", { current_version: file.version });
      if (file.approvalStatus === "approved") throw new AppError("CONFLICT", "You’ve already approved this version. Send a message if something has changed.");
      await db.$transaction(async (tx) => {
        const response = await tx.designResponse.create({ data: { orderId: file.orderId, fileId: file.id, kind: "change_request", version: file.version, body: body.description, affectedArea: body.affected_area || null } });
        await claim(tx, file.orderId, body.attachment_ids, { designResponseId: response.id });
        await tx.orderFile.update({ where: { id: file.id }, data: { approvalStatus: "changes_requested" } });
      });
      await record(request, "design.changes_requested", file.id, `asked for changes to “${file.title}”`);
      return ok(request, { design: designDetail(await ownedDesign(request)) });
    });

    /**
     * Kept for compatibility: a design comment now lives with the other
     * contextual comments (GET/POST /customer-portal/comments), tied to the
     * version it is about. The response shape is unchanged.
     */
    app.post("/customer-portal/designs/:designId/feedback", async (request) => {
      const file = await ownedDesign(request);
      const body = parse(z.object({ version: versionField, body: longText("Write your comment.") }), request.body);
      const order = await loadOrder(request);
      const out = await createComment(db, {
        orderId: file.orderId,
        author: { type: "customer", id: order.customerId, name: order.customer.firstName },
        input: { context_type: "design", context_id: file.id, version: Math.min(body.version, file.version), body: body.body, client_key: `fb_${randomToken(12)}`, attachment_ids: [] },
      });
      await record(request, "comment.created", file.id, `commented on “${out.context.label}”`, { entityType: "OrderFile", path: `?section=designs&item=${file.id}` });
      return ok(request, { design: designDetail(await ownedDesign(request)) });
    });

    // ── Contextual comments ──────────────────────────────────────────────
    const fileUrl = (a: { id: string }) => `/api/v1/customer-portal/files/${a.id}`;

    app.get("/customer-portal/comments", async (request) => {
      const q = parse(contextQuery, request.query);
      const id = orderId(request);
      // A specific context must be one the customer can see.
      if (q.context_type) await resolveContext(db, id, { type: q.context_type, id: q.context_id ?? (q.context_type === "order" ? id : null), version: q.version }, "customer");
      const threads = await listThreads(db, id, { type: q.context_type, id: q.context_type === "order" ? id : q.context_id, version: q.version }, "customer");
      return ok(request, { comments: threads.map(({ row, label }) => threadView(row, "customer", fileUrl, label)) });
    });

    app.post("/customer-portal/comments", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (request) => {
      const input = parse(commentInput, request.body);
      const order = await loadOrder(request);
      // Visibility is never taken from the customer: their comments are always shared.
      const out = await createComment(db, {
        orderId: order.id,
        author: { type: "customer", id: order.customerId, name: order.customer.firstName },
        input: { ...input, visibility: undefined },
      });
      if (out.created) {
        const ctx = out.context;
        const entityType = { order: "Order", garment: "Garment", design: "OrderFile", fitting: "Fitting" }[ctx.type];
        await record(request, "comment.created", ctx.id, `${out.comment.parentId ? "replied to a comment on" : "commented on"} ${ctx.type === "order" ? "the order" : `“${ctx.label}”`}`, {
          entityType,
          path: ctx.section === "overview" ? "" : `?section=${ctx.section}&item=${ctx.item}`,
        });
      }
      return ok(request, { comment: threadView(out.thread, "customer", fileUrl, out.context.label) });
    });

    // ── Production & fittings (BE-05, BE-09) ─────────────────────────────
    app.get("/customer-portal/production", async (request) => {
      const id = orderId(request);
      const [stages, fittings] = await Promise.all([
        db.productionStage.findMany({ where: { orderId: id }, orderBy: { position: "asc" } }),
        db.fitting.findMany({ where: { orderId: id, visible: true, order: { showFittings: true } }, orderBy: { startsAt: "asc" } }),
      ]);
      const today = startOfToday();
      return ok(request, {
        progress: productionProgress(stages),
        // Skipped and hidden stages are excluded from the customer timeline.
        stages: stages
          .filter((s) => s.visible && s.status !== "skipped")
          .map((s) => ({
            id: s.id,
            name: s.name,
            status: s.status !== "completed" && s.expectedDate && s.expectedDate < today ? "overdue" : s.status,
            expected_date: iso(s.expectedDate),
            completed_at: iso(s.completedAt),
            update: s.customerUpdate,
          })),
        fittings: fittings.map(fittingView),
      });
    });

    // ── Conversations (BE-06) ────────────────────────────────────────────
    /**
     * History (newest page, or ?before= for older) or, for live updates,
     * ?after= for anything newer. Opening the newest page marks the thread
     * read; polling with ?after= does not (the page calls /messages/read).
     */
    app.get("/customer-portal/messages", async (request) => {
      const q = parse(
        z.object({ before: z.iso.datetime().optional(), after: z.iso.datetime().optional(), limit: z.coerce.number().int().min(1).max(50).default(30) }),
        request.query,
      );
      const id = orderId(request);
      const rows = await db.message.findMany({
        where: { orderId: id, ...(q.before ? { createdAt: { lt: new Date(q.before) } } : q.after ? { createdAt: { gt: new Date(q.after) } } : {}) },
        orderBy: { createdAt: q.after ? "asc" : "desc" },
        take: q.limit + 1,
        include: messageInclude,
      });
      if (!q.before && !q.after && !request.portal!.preview) await db.order.update({ where: { id }, data: { customerReadMessagesAt: new Date() } });
      const more = rows.length > q.limit;
      const page = rows.slice(0, q.limit);
      const order = await db.order.findUniqueOrThrow({ where: { id }, select: { designerReadMessagesAt: true, customerReadMessagesAt: true } });
      return ok(request, {
        messages: (q.after ? page : page.reverse()).map(messageView),
        has_more: more,
        // Own messages created at or before this time have been seen by the designer.
        read_state: { other_read_at: order.designerReadMessagesAt?.toISOString() ?? null, my_read_at: order.customerReadMessagesAt?.toISOString() ?? null },
      });
    });

    app.post("/customer-portal/messages/read", async (request) => {
      const at = new Date();
      await db.order.update({ where: { id: orderId(request) }, data: { customerReadMessagesAt: at } });
      return ok(request, { read_at: at.toISOString() });
    });

    app.post("/customer-portal/messages", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (request) => {
      const order = await loadOrder(request);
      const body = parse(
        z
          .object({
            body: z.string().trim().max(4000, { error: "Keep messages under 4,000 characters." }).default(""),
            client_key: z.string().min(8).max(64, { error: "Invalid message key." }),
            attachment_ids: attachmentIds,
            reply_to_id: z.string().min(1).max(64).nullish(),
          })
          .refine((v) => v.body.length > 0 || v.attachment_ids.length > 0, { error: "Write a message or attach a file.", path: ["body"] }),
        request.body,
      );
      // Duplicate protection: the same client key returns the original message.
      const existing = await db.message.findUnique({ where: { orderId_clientKey: { orderId: order.id, clientKey: body.client_key } }, include: messageInclude });
      if (existing) return ok(request, { message: messageView(existing) });
      if (body.reply_to_id && !(await db.message.count({ where: { id: body.reply_to_id, orderId: order.id } }))) {
        throw new AppError("RESOURCE_NOT_FOUND", "The message you’re replying to isn’t available.");
      }
      const message = await db.$transaction(async (tx) => {
        const m = await tx.message.create({
          data: { orderId: order.id, senderType: "customer", senderName: order.customer.firstName, body: body.body, clientKey: body.client_key, replyToId: body.reply_to_id ?? null },
        });
        await claim(tx, order.id, body.attachment_ids, { messageId: m.id });
        // Writing a message means the customer has read the thread up to now.
        await tx.order.update({ where: { id: order.id }, data: { customerReadMessagesAt: new Date() } });
        return tx.message.findUniqueOrThrow({ where: { id: m.id }, include: messageInclude });
      });
      await record(request, "message.sent", message.id, "sent you a message", { entityType: "Message", path: "?section=conversations" });
      return ok(request, { message: messageView(message) });
    });

    // ── Files (BE-07) ────────────────────────────────────────────────────
    app.post("/customer-portal/files", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request) => {
      const id = orderId(request);
      const buf = request.body;
      if (!Buffer.isBuffer(buf) || buf.length === 0) throw new AppError("UNSUPPORTED_FILE_TYPE", "Upload a PNG, JPG, WebP or PDF file.");
      const mime = sniffImage(buf) ?? (buf.subarray(0, 5).toString("ascii") === "%PDF-" ? "application/pdf" : null);
      if (!mime) throw new AppError("UNSUPPORTED_FILE_TYPE", "Upload a PNG, JPG, WebP or PDF file.");
      const pending = await db.attachment.count({ where: { orderId: id, uploadedBy: "customer", messageId: null, commentId: null, designResponseId: null, adjustmentId: null, issueId: null, feedbackId: null } });
      if (pending >= 20) throw new AppError("CONFLICT", "Send or remove your pending uploads first.");
      const key = await storage.put(`orders/${id}/customer`, buf);
      const a = await db.attachment.create({ data: { orderId: id, uploadedBy: "customer", fileName: cleanName(request.headers["x-file-name"]), mime, size: buf.length, storageKey: key } });
      return ok(request, { attachment: attachmentView(a) });
    });

    app.get("/customer-portal/files/:fileId", async (request, reply) => {
      const { fileId } = parse(z.object({ fileId: z.string().min(1).max(64) }), request.params);
      // Only attachments of this order: designer attachments are shared in the
      // conversation; business-only order files never come through here.
      // Customer uploads, files in the conversation, and files on comments the
      // customer can see. Never files on internal comments.
      const a = await db.attachment.findFirst({
        where: { id: fileId, orderId: orderId(request), OR: [{ uploadedBy: "customer" }, { messageId: { not: null } }, { comment: { visibility: "customer" } }] },
      });
      if (!a) throw new AppError("RESOURCE_NOT_FOUND", "File not found.");
      const bytes = await storage.get(a.storageKey);
      if (!bytes) throw new AppError("RESOURCE_NOT_FOUND", "File not found.");
      return sendFile(reply, bytes, a.mime, a.fileName);
    });

    // ── Adjustments (BE-08) ──────────────────────────────────────────────
    const adjInclude = { garment: true, fitting: true, notes: { orderBy: { createdAt: "asc" } }, attachments: true } satisfies Prisma.AdjustmentInclude;

    app.get("/customer-portal/adjustments", async (request) => {
      const rows = await db.adjustment.findMany({ where: { orderId: orderId(request) }, orderBy: { createdAt: "desc" }, include: adjInclude });
      return ok(request, { adjustments: rows.map(adjustmentView) });
    });

    app.post("/customer-portal/adjustments", async (request) => {
      const id = orderId(request);
      const body = parse(
        z.object({
          garment_id: z.string().max(64).nullish(),
          fitting_id: z.string().max(64).nullish(),
          title: z.string({ error: "Give your request a title." }).trim().min(1, { error: "Give your request a title." }).max(120),
          description: longText("Describe the adjustment you need."),
          attachment_ids: attachmentIds,
        }),
        request.body,
      );
      if (body.garment_id && !(await db.garment.findFirst({ where: { id: body.garment_id, orderId: id } }))) throw new AppError("VALIDATION_ERROR", "Some fields need attention.", { fields: { garment_id: "Choose one of your garments." } });
      if (body.fitting_id && !(await db.fitting.findFirst({ where: { id: body.fitting_id, orderId: id, visible: true } }))) throw new AppError("VALIDATION_ERROR", "Some fields need attention.", { fields: { fitting_id: "Choose one of your fittings." } });
      const adj = await db.$transaction(async (tx) => {
        const a = await tx.adjustment.create({ data: { orderId: id, garmentId: body.garment_id ?? null, fittingId: body.fitting_id ?? null, title: body.title, description: body.description } });
        await tx.adjustmentNote.create({ data: { adjustmentId: a.id, authorType: "customer", status: "submitted" } });
        await claim(tx, id, body.attachment_ids, { adjustmentId: a.id });
        return tx.adjustment.findUniqueOrThrow({ where: { id: a.id }, include: adjInclude });
      });
      await record(request, "adjustment.requested", adj.id, `requested an adjustment: “${adj.title}”`);
      return ok(request, { adjustment: adjustmentView(adj) });
    });

    async function ownedAdjustment(request: FastifyRequest) {
      const { adjustmentId } = parse(z.object({ adjustmentId: z.string().min(1).max(64) }), request.params);
      const a = await db.adjustment.findFirst({ where: { id: adjustmentId, orderId: orderId(request) }, include: adjInclude });
      if (!a) throw new AppError("RESOURCE_NOT_FOUND", "Request not found.");
      return a;
    }

    app.get("/customer-portal/adjustments/:adjustmentId", async (request) => ok(request, { adjustment: adjustmentView(await ownedAdjustment(request)) }));

    app.post("/customer-portal/adjustments/:adjustmentId/messages", async (request) => {
      const a = await ownedAdjustment(request);
      if (["completed", "declined", "withdrawn"].includes(a.status)) throw new AppError("CONFLICT", "This request is closed. Start a new one or send a message.");
      const body = parse(z.object({ body: longText("Write your reply.") }), request.body);
      // Answering a clarification sends it back for review.
      const status = a.status === "awaiting_clarification" ? "under_review" : null;
      await db.$transaction([
        db.adjustmentNote.create({ data: { adjustmentId: a.id, authorType: "customer", body: body.body, status } }),
        ...(status ? [db.adjustment.update({ where: { id: a.id }, data: { status } })] : []),
      ]);
      await record(request, "adjustment.replied", a.id, `replied about “${a.title}”`);
      return ok(request, { adjustment: adjustmentView(await ownedAdjustment(request)) });
    });

    app.post("/customer-portal/adjustments/:adjustmentId/withdraw", async (request) => {
      const a = await ownedAdjustment(request);
      // Withdrawal only before the designer has started work.
      if (!["submitted", "under_review", "awaiting_clarification"].includes(a.status)) throw new AppError("CONFLICT", "This request can no longer be withdrawn.");
      await db.$transaction([
        db.adjustment.update({ where: { id: a.id }, data: { status: "withdrawn" } }),
        db.adjustmentNote.create({ data: { adjustmentId: a.id, authorType: "customer", status: "withdrawn" } }),
      ]);
      await record(request, "adjustment.withdrawn", a.id, `withdrew “${a.title}”`);
      return ok(request, { adjustment: adjustmentView(await ownedAdjustment(request)) });
    });

    // ── Payments (BE-10) ─────────────────────────────────────────────────
    app.get("/customer-portal/payments", async (request) => {
      const id = orderId(request);
      const order = await db.order.findUniqueOrThrow({ where: { id }, include: { payments: { orderBy: { receivedAt: "asc" } }, garments: { orderBy: { position: "asc" } } } });
      return ok(request, {
        currency: order.currency ?? (await db.business.findUniqueOrThrow({ where: { id: order.businessId } })).currency,
        summary: paymentSummary(order),
        deposit_due: iso(order.depositDueDate),
        breakdown: order.garments.filter((g) => g.price != null).map((g) => ({ name: g.name, quantity: g.quantity, amount: g.price! * g.quantity })),
        // Designer notes are internal; only the customer-facing fields go out.
        payments: order.payments.map((p) => ({ id: p.id, amount: p.amount, received_at: iso(p.receivedAt), method: p.method, reference: p.reference, kind: p.kind })),
      });
    });

    // ── Collection / delivery (BE-11) ────────────────────────────────────
    app.get("/customer-portal/fulfillment", async (request) => {
      const order = await loadOrder(request);
      const issues = await db.fulfillmentIssue.findMany({ where: { orderId: order.id }, orderBy: { createdAt: "desc" } });
      return ok(request, { fulfillment: fulfillmentView(order, issues) });
    });

    app.post("/customer-portal/fulfillment/confirm-receipt", async (request) => {
      const order = await loadOrder(request);
      if (!["ready", "out_for_delivery", "delivered"].includes(order.fulfillmentStatus)) throw new AppError("CONFLICT", "Your order isn’t ready yet.");
      // Idempotent and immutable: the first confirmation time is kept.
      if (!order.receiptConfirmedAt) {
        const { count } = await db.order.updateMany({ where: { id: order.id, receiptConfirmedAt: null }, data: { receiptConfirmedAt: new Date() } });
        if (count) await record(request, "fulfillment.receipt_confirmed", order.id, "confirmed they received the order");
      }
      const fresh = await loadOrder(request);
      const issues = await db.fulfillmentIssue.findMany({ where: { orderId: order.id }, orderBy: { createdAt: "desc" } });
      return ok(request, { fulfillment: fulfillmentView(fresh, issues) });
    });

    app.post("/customer-portal/fulfillment/report-issue", async (request) => {
      const order = await loadOrder(request);
      const body = parse(z.object({ description: longText("Tell us what went wrong."), attachment_ids: attachmentIds }), request.body);
      await db.$transaction(async (tx) => {
        const issue = await tx.fulfillmentIssue.create({ data: { orderId: order.id, description: body.description } });
        await claim(tx, order.id, body.attachment_ids, { issueId: issue.id });
      });
      await record(request, "fulfillment.issue_reported", order.id, "reported a problem with their order");
      const issues = await db.fulfillmentIssue.findMany({ where: { orderId: order.id }, orderBy: { createdAt: "desc" } });
      return ok(request, { fulfillment: fulfillmentView(order, issues) });
    });

    // ── Feedback (BE-12) ─────────────────────────────────────────────────
    app.get("/customer-portal/feedback", async (request) => {
      const order = await loadOrder(request);
      const existing = await db.feedback.findUnique({ where: { orderId: order.id } });
      return ok(request, { eligible: !!order.receiptConfirmedAt, submitted_at: existing?.createdAt.toISOString() ?? null });
    });

    app.post("/customer-portal/feedback", async (request) => {
      const order = await loadOrder(request);
      if (!order.receiptConfirmedAt) throw new AppError("CONFLICT", "You can leave feedback once you’ve received your order.");
      const choice = (values: readonly string[]) => z.enum(values as [string, ...string[]]).nullish();
      const body = parse(
        z.object({
          rating: z.number({ error: "Choose a rating." }).int().min(1, { error: "Choose a rating." }).max(5),
          garment: choice(["very_satisfied", "satisfied", "neutral", "unsatisfied"]),
          communication: choice(["excellent", "good", "fair", "poor"]),
          timeliness: choice(["on_time", "a_little_late", "late"]),
          order_again: choice(["definitely", "maybe", "no"]),
          comment: z.string().trim().max(2000).nullish(),
          // Consent is explicit, separate and opt-in (FE-11).
          testimonial_consent: z.boolean().default(false),
          marketing_consent: z.boolean().default(false),
          attachment_ids: attachmentIds,
        }),
        request.body,
      );
      if (await db.feedback.findUnique({ where: { orderId: order.id } })) throw new AppError("CONFLICT", "You’ve already shared feedback for this order. Thank you!");
      await db.$transaction(async (tx) => {
        const f = await tx.feedback.create({
          data: {
            orderId: order.id,
            rating: body.rating,
            garmentRating: body.garment ?? null,
            communicationRating: body.communication ?? null,
            timelinessRating: body.timeliness ?? null,
            orderAgain: body.order_again ?? null,
            comment: body.comment || null,
            testimonialConsent: body.testimonial_consent,
            marketingConsent: body.marketing_consent,
          },
        });
        await claim(tx, order.id, body.attachment_ids, { feedbackId: f.id });
      });
      await record(request, "feedback.submitted", order.id, `left feedback (${body.rating}/5)`);
      return ok(request, { submitted: true });
    });

    // ── Helpers ──────────────────────────────────────────────────────────

    /** Audit the customer action and email the designer (never blocks the action). */
    async function record(request: FastifyRequest, eventType: string, entityId: string, summary: string, opts: { entityType?: string; path?: string } = {}) {
      const order = await db.order.findUniqueOrThrow({ where: { id: orderId(request) }, include: { customer: true, business: { include: { users: true } } } });
      await audit(db, { eventType, actorType: "customer", actorId: order.customerId, businessId: order.businessId, orderId: order.id, entityType: opts.entityType, entityId, customerVisible: true, metadata: { summary } });
      for (const user of order.business.users) {
        // Settings → Notifications: each designer chooses which customer actions they're emailed about.
        if (!wantsEmail(user.notificationPrefs, eventType)) continue;
        try {
          await mailer.send({
            kind: "designer_notification",
            to: user.email,
            businessName: order.business.displayName || order.business.name,
            customerName: order.customer.firstName,
            orderReference: order.reference,
            summary,
            url: `${env.WEB_ORIGIN}/orders/${order.id}${opts.path ?? ""}`,
          });
        } catch (err) {
          // BE-13: email failure must not roll back a committed customer action.
          console.error("designer notification failed", { eventType, err });
        }
      }
    }
  };
}

// ── Pure helpers ─────────────────────────────────────────────────────────

const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const startOfToday = () => new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");

const longText = (msg: string) =>
  z.string({ error: msg }).trim().min(1, { error: msg }).max(2000, { error: "Keep it under 2,000 characters." });

const attachmentIds = z.array(z.string().min(1).max(64)).max(5, { error: "Attach up to 5 files." }).default([]);

type AttachTarget = { messageId?: string; designResponseId?: string; adjustmentId?: string; issueId?: string; feedbackId?: string };

/** Attach the customer's own pending uploads to an entity of the same order. */
async function claim(tx: Prisma.TransactionClient, orderId: string, ids: string[], target: AttachTarget) {
  if (!ids.length) return;
  const { count } = await tx.attachment.updateMany({
    where: { id: { in: ids }, orderId, uploadedBy: "customer", messageId: null, commentId: null, designResponseId: null, adjustmentId: null, issueId: null, feedbackId: null },
    data: target,
  });
  if (count !== new Set(ids).size) throw new AppError("VALIDATION_ERROR", "One of the attachments couldn’t be used. Upload it again.");
}

function sendFile(reply: import("fastify").FastifyReply, bytes: Buffer, mime: string, name?: string) {
  reply
    .header("Content-Type", mime)
    .header("Content-Disposition", `inline${name ? `; filename="${name.replace(/[^\w.-]/g, "_")}"` : ""}`)
    .header("Content-Security-Policy", "default-src 'none'; sandbox");
  return reply.send(bytes);
}

function cleanName(header: string | string[] | undefined) {
  const raw = (Array.isArray(header) ? header[0] : header) ?? "upload";
  let name = raw;
  try {
    name = decodeURIComponent(raw);
  } catch {
    /* keep raw */
  }
  return name.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 120) || "upload";
}

type Stage = { name: string; status: string; visible: boolean; expectedDate: Date | null };

/**
 * Progress over customer-visible, non-skipped stages: completed ÷ applicable.
 * No applicable stages → null (never "100%").
 */
export function productionProgress(stages: Stage[]) {
  const applicable = stages.filter((s) => s.visible && s.status !== "skipped");
  if (!applicable.length) return null;
  const done = applicable.filter((s) => s.status === "completed").length;
  const current = applicable.find((s) => s.status === "in_progress" || s.status === "on_hold") ?? applicable.find((s) => s.status !== "completed") ?? null;
  return {
    percent: Math.round((done / applicable.length) * 100),
    completed: done,
    total: applicable.length,
    current: current ? { name: current.name, status: current.status } : null,
    stages: applicable.map((s) => ({ name: s.name, status: s.status })),
  };
}

function customerStatus(order: { fulfillmentStatus: string; receiptConfirmedAt: Date | null; status: string }, awaiting: number, stages: Stage[]) {
  if (order.status === "completed" || order.receiptConfirmedAt) return "completed";
  if (order.fulfillmentStatus === "ready") return "ready_for_collection";
  if (order.fulfillmentStatus === "out_for_delivery") return "out_for_delivery";
  if (order.fulfillmentStatus === "delivered") return "delivered";
  if (awaiting > 0) return "awaiting_approval";
  const visible = stages.filter((s) => s.visible && s.status !== "skipped");
  if (visible.some((s) => s.status === "on_hold")) return "on_hold";
  if (visible.some((s) => s.status === "in_progress" || s.status === "completed")) return "in_production";
  return "getting_started";
}

function garmentStatus(files: Array<{ approvalStatus: string | null }>, stages: Stage[]) {
  if (files.some((f) => f.approvalStatus === "awaiting")) return "awaiting_approval";
  if (files.some((f) => f.approvalStatus === "changes_requested")) return "changes_requested";
  return stages.some((s) => s.visible && (s.status === "in_progress" || s.status === "completed")) ? "in_production" : "not_started";
}

/** Only the contact details the designer marked "Visible to customers" (Settings → Business profile). */
function businessView(b: Business) {
  return {
    name: b.displayName || b.name,
    category: b.category,
    description: b.description,
    brand_color: b.brandColor,
    logo_url: b.logoMime && b.logoUpdatedAt ? `/api/v1/customer-portal/logo?v=${b.logoUpdatedAt.getTime()}` : null,
    phone: b.showPhone ? b.phone : null,
    website: b.showWebsite ? b.website : null,
    email: b.showEmail ? b.contactEmail : null,
    address: b.showAddress ? b.address : null,
    instagram: b.showInstagram ? b.instagram : null,
  };
}

const SECTION_ROUTES: Array<[string, "showDesigns" | "showProduction" | "showPayments" | "showCollection"]> = [
  ["/api/v1/customer-portal/designs", "showDesigns"],
  ["/api/v1/customer-portal/production", "showProduction"],
  ["/api/v1/customer-portal/payments", "showPayments"],
  ["/api/v1/customer-portal/fulfillment", "showCollection"],
];

function sectionsView(o: { showProduction: boolean; showDesigns: boolean; showFittings: boolean; showPayments: boolean; showCollection: boolean; measurementsVisible: boolean }) {
  return { production: o.showProduction, designs: o.showDesigns, fittings: o.showFittings, payments: o.showPayments, collection: o.showCollection, measurements: o.measurementsVisible };
}

function garmentView(g: { id: string; name: string; category: string; type: string; quantity: number; description: string | null }) {
  return { id: g.id, name: g.name, category: g.category, type: g.type, quantity: g.quantity, description: g.description };
}

const designUrl = (f: { id: string; version: number }) => `/api/v1/customer-portal/designs/${f.id}/content?v=${f.version}`;

function designState(f: { approvalStatus: string | null; approvalRequested: boolean }) {
  return f.approvalStatus ?? "shared";
}

function designSummary(f: { id: string; title: string; version: number; updatedAt: Date; approvalStatus: string | null; approvalRequested: boolean; designerNote?: string | null }) {
  return { id: f.id, title: f.title, version: f.version, uploaded_at: f.updatedAt.toISOString(), status: designState(f), note: f.designerNote ?? null, url: designUrl(f) };
}

type FileWithResponses = Prisma.OrderFileGetPayload<{ include: { responses: { include: { attachments: true } }; garment: true } }>;

function designDetail(f: FileWithResponses) {
  return {
    ...designSummary(f),
    garment: f.garment?.name ?? null,
    description: f.description,
    // Approval is tied to the exact version it was given for.
    responses: f.responses.map((r) => ({
      id: r.id,
      kind: r.kind,
      version: r.version,
      body: r.body,
      affected_area: r.affectedArea,
      created_at: r.createdAt.toISOString(),
      attachments: r.attachments.map(attachmentView),
    })),
  };
}

function fittingView(f: { id: string; title: string; startsAt: Date; location: string | null; instructions: string | null; status: string }) {
  return { id: f.id, title: f.title, starts_at: f.startsAt.toISOString(), location: f.location, instructions: f.instructions, status: f.status };
}

function attachmentView(a: { id: string; fileName: string; mime: string; size: number; uploadedBy: string }) {
  return { id: a.id, file_name: a.fileName, mime: a.mime, size: a.size, uploaded_by: a.uploadedBy, url: `/api/v1/customer-portal/files/${a.id}` };
}

const messageInclude = { attachments: true, replyTo: { select: { id: true, senderType: true, senderName: true, body: true } } } satisfies Prisma.MessageInclude;

function messageView(m: Prisma.MessageGetPayload<{ include: typeof messageInclude }>) {
  return {
    id: m.id,
    sender: m.senderType,
    sender_name: m.senderName,
    body: m.body,
    client_key: m.clientKey,
    created_at: m.createdAt.toISOString(),
    attachments: m.attachments.map(attachmentView),
    reply_to: m.replyTo ? { id: m.replyTo.id, sender: m.replyTo.senderType, sender_name: m.replyTo.senderName, body: m.replyTo.body.slice(0, 160) } : null,
  };
}

function adjustmentView(a: Prisma.AdjustmentGetPayload<{ include: { garment: true; fitting: true; notes: true; attachments: true } }>) {
  return {
    id: a.id,
    title: a.title,
    description: a.description,
    status: a.status,
    garment: a.garment ? { id: a.garment.id, name: a.garment.name } : null,
    fitting: a.fitting && a.fitting.visible ? fittingView(a.fitting) : null,
    created_at: a.createdAt.toISOString(),
    updated_at: a.updatedAt.toISOString(),
    can_withdraw: ["submitted", "under_review", "awaiting_clarification"].includes(a.status),
    notes: a.notes.map((n) => ({ id: n.id, author: n.authorType, body: n.body, status: n.status, created_at: n.createdAt.toISOString() })),
    attachments: a.attachments.map(attachmentView),
  };
}

function fulfillmentView(
  o: { fulfillmentMethod: string | null; fulfillmentStatus: string; fulfillmentDate: Date | null; fulfillmentWindow: string | null; fulfillmentAddress: string | null; fulfillmentAddressVisible: boolean; fulfillmentInstructions: string | null; trackingReference: string | null; receiptConfirmedAt: Date | null; business: { phone: string | null; showPhone: boolean } },
  issues: Array<{ id: string; description: string; status: string; resolution: string | null; resolvedAt: Date | null; createdAt: Date }>,
) {
  return {
    method: o.fulfillmentMethod,
    status: o.fulfillmentStatus,
    date: iso(o.fulfillmentDate),
    window: o.fulfillmentWindow,
    // Shown only when the designer chose to share it.
    address: o.fulfillmentAddressVisible ? o.fulfillmentAddress : null,
    instructions: o.fulfillmentInstructions,
    tracking_reference: o.trackingReference,
    contact_phone: o.business.showPhone ? o.business.phone : null,
    receipt_confirmed_at: o.receiptConfirmedAt?.toISOString() ?? null,
    // An open issue means the order isn't presented as successfully completed.
    open_issue: issues.some((i) => i.status === "open"),
    issues: issues.map((i) => ({ id: i.id, description: i.description, status: i.status, resolution: i.resolution, resolved_at: i.resolvedAt?.toISOString() ?? null, created_at: i.createdAt.toISOString() })),
  };
}
