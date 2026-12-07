import type { Prisma } from "@prisma/client";
import { z } from "zod";
import type { Db } from "../lib/db.js";
import { AppError } from "../lib/errors.js";

/**
 * Contextual comments (order, garment, design version, fitting), shared by
 * the designer workspace and the customer portal.
 *
 * Every context is resolved against the order taken from the session, never
 * from the request, so an id from another order reads as "not found". The
 * customer only ever sees customer-visible comments on things they can see:
 * shared designs (and versions up to the current one), live garments and
 * visible fittings. Internal comments are designer-only.
 */
export const COMMENT_CONTEXTS = ["order", "garment", "design", "fitting"] as const;
export type CommentContext = (typeof COMMENT_CONTEXTS)[number];
export type Audience = "designer" | "customer";

const id = z.string().min(1).max(64);

export const contextQuery = z.object({
  context_type: z.enum(COMMENT_CONTEXTS).optional(),
  context_id: id.optional(),
  version: z.coerce.number().int().min(1).max(10_000).optional(),
});

export const commentInput = z
  .object({
    context_type: z.enum(COMMENT_CONTEXTS, { error: "Choose what the comment is about." }).optional(),
    context_id: id.optional(),
    version: z.number().int().min(1).max(10_000).optional(),
    parent_id: id.nullish(),
    body: z.string().trim().max(4000, { error: "Keep comments under 4,000 characters." }).default(""),
    client_key: z.string().trim().min(8).max(64, { error: "Invalid comment key." }),
    attachment_ids: z.array(id).max(5, { error: "Attach up to 5 files." }).default([]),
    /** Designer only; a customer's comment is always customer-visible. */
    visibility: z.enum(["customer", "internal"]).optional(),
  })
  .refine((v) => v.body.length > 0 || v.attachment_ids.length > 0, { error: "Write a comment or attach a file.", path: ["body"] })
  .refine((v) => Boolean(v.parent_id) || Boolean(v.context_type), { error: "Choose what the comment is about.", path: ["context_type"] });

export type ResolvedContext = {
  type: CommentContext;
  id: string;
  version: number | null;
  label: string;
  /** Where the context lives in the designer workspace (order section + item). */
  section: "overview" | "garments" | "designs" | "fittings";
  item: string | null;
};

const notFound = () => new AppError("RESOURCE_NOT_FOUND", "That isn’t part of this order.");

export async function resolveContext(
  db: Db | Prisma.TransactionClient,
  orderId: string,
  input: { type: CommentContext; id?: string | null; version?: number | null },
  audience: Audience,
): Promise<ResolvedContext> {
  switch (input.type) {
    case "order":
      if (input.id && input.id !== orderId) throw notFound();
      return { type: "order", id: orderId, version: null, label: "the order", section: "overview", item: null };
    case "garment": {
      const g = input.id ? await db.garment.findFirst({ where: { id: input.id, orderId } }) : null;
      if (!g || (audience === "customer" && g.archivedAt)) throw notFound();
      return { type: "garment", id: g.id, version: null, label: g.name, section: "garments", item: g.id };
    }
    case "design": {
      if (audience === "customer" && !(await orderShares(db, orderId, "showDesigns"))) throw notFound();
      const f = input.id ? await db.orderFile.findFirst({ where: { id: input.id, orderId } }) : null;
      if (!f || (audience === "customer" && f.visibility !== "customer")) throw notFound();
      const version = input.version ?? f.version;
      if (version > f.version) throw notFound();
      return { type: "design", id: f.id, version, label: `${f.title} v${version}`, section: "designs", item: f.id };
    }
    case "fitting": {
      if (audience === "customer" && !(await orderShares(db, orderId, "showFittings"))) throw notFound();
      const fit = input.id ? await db.fitting.findFirst({ where: { id: input.id, orderId } }) : null;
      if (!fit || (audience === "customer" && !fit.visible)) throw notFound();
      return { type: "fitting", id: fit.id, version: null, label: fit.title, section: "fittings", item: fit.id };
    }
  }
}

// A customer can only reach a design or fitting context when the designer has shared that
// section on this order (Settings → Customer portal / per-order override). Designers always pass.
async function orderShares(db: Db | Prisma.TransactionClient, orderId: string, field: "showDesigns" | "showFittings") {
  const order = await db.order.findUnique({ where: { id: orderId }, select: { [field]: true } });
  return Boolean(order?.[field]);
}

export const commentInclude = {
  attachments: true,
  replies: { orderBy: { createdAt: "asc" }, include: { attachments: true } },
} satisfies Prisma.CommentInclude;
type CommentRow = Prisma.CommentGetPayload<{ include: { attachments: true } }>;
type ThreadRow = Prisma.CommentGetPayload<{ include: typeof commentInclude }>;

type AttachmentUrl = (a: { id: string }) => string;

function attachmentView(a: CommentRow["attachments"][number], url: AttachmentUrl) {
  return { id: a.id, file_name: a.fileName, mime: a.mime, size: a.size, uploaded_by: a.uploadedBy, url: url(a) };
}

function entryView(c: CommentRow, viewer: Audience, url: AttachmentUrl) {
  return {
    id: c.id,
    author: { type: c.authorType, name: c.authorName, is_me: c.authorType === viewer },
    body: c.body,
    visibility: c.visibility,
    client_key: c.clientKey,
    created_at: c.createdAt.toISOString(),
    attachments: c.attachments.map((a) => attachmentView(a, url)),
  };
}

export function threadView(t: ThreadRow, viewer: Audience, url: AttachmentUrl, label?: string) {
  // Replies the viewer may not see are filtered by the query; this is a second guard.
  const replies = t.replies.filter((r) => viewer === "designer" || r.visibility === "customer");
  const last = replies[replies.length - 1] ?? t;
  return {
    ...entryView(t, viewer, url),
    context: { type: t.contextType as CommentContext, id: t.contextId, version: t.designVersion, label: label ?? null },
    replies: replies.map((r) => entryView(r, viewer, url)),
    last_activity_at: last.createdAt.toISOString(),
    /** The other party spoke last: a response is due from the viewer. */
    awaiting_reply: last.authorType !== viewer,
  };
}

/**
 * Threads on an order, optionally for one context. For the customer, only
 * customer-visible threads (and replies) on contexts they can still see.
 */
export async function listThreads(
  db: Db,
  orderId: string,
  filter: { type?: CommentContext; id?: string; version?: number },
  viewer: Audience,
) {
  const where: Prisma.CommentWhereInput = {
    orderId,
    parentId: null,
    ...(filter.type ? { contextType: filter.type } : {}),
    ...(filter.id ? { contextId: filter.id } : {}),
    ...(filter.version ? { designVersion: filter.version } : {}),
    ...(viewer === "customer" ? { visibility: "customer" } : {}),
  };
  // The customer's query only loads customer-visible replies.
  const rows: ThreadRow[] = await db.comment.findMany({
    where,
    include: { attachments: true, replies: { where: viewer === "customer" ? { visibility: "customer" } : {}, orderBy: { createdAt: "asc" }, include: { attachments: true } } },
    orderBy: { createdAt: "asc" },
  });
  const labels = await contextLabels(db, orderId, viewer);
  // A thread whose context the viewer can't see (design made private, garment archived…) is left out.
  return rows.filter((t) => labels.has(key(t))).map((t) => ({ row: t, label: labels.get(key(t))! }));
}

const key = (t: { contextType: string; contextId: string; designVersion: number | null }) =>
  t.contextType === "design" ? `design:${t.contextId}:${t.designVersion ?? 0}` : `${t.contextType}:${t.contextId}`;

/** Labels for every context of the order the viewer may see. */
async function contextLabels(db: Db, orderId: string, viewer: Audience) {
  const customer = viewer === "customer";
  // A customer sees design/fitting threads only when the designer shares that
  // section on this order (Settings → Customer portal / per-order override).
  const order = customer ? await db.order.findUnique({ where: { id: orderId }, select: { showDesigns: true, showFittings: true } }) : null;
  const [garments, files, fittings] = await Promise.all([
    db.garment.findMany({ where: { orderId, ...(customer ? { archivedAt: null } : {}) }, select: { id: true, name: true } }),
    customer && !order?.showDesigns ? [] : db.orderFile.findMany({ where: { orderId, ...(customer ? { visibility: "customer" } : {}) }, select: { id: true, title: true, version: true } }),
    customer && !order?.showFittings ? [] : db.fitting.findMany({ where: { orderId, ...(customer ? { visible: true } : {}) }, select: { id: true, title: true } }),
  ]);
  const labels = new Map<string, string>([[`order:${orderId}`, "the order"]]);
  for (const g of garments) labels.set(`garment:${g.id}`, g.name);
  for (const f of files) for (let v = 1; v <= f.version; v++) labels.set(`design:${f.id}:${v}`, `${f.title} v${v}`);
  for (const fit of fittings) labels.set(`fitting:${fit.id}`, fit.title);
  return labels;
}

export type AttachmentClaim = { orderId: string; ids: string[]; uploadedBy: Audience };

/** Attach the sender's own, not-yet-used uploads from the same order. */
export async function claimAttachments(tx: Prisma.TransactionClient, claim: AttachmentClaim, target: { commentId?: string; messageId?: string }) {
  if (!claim.ids.length) return;
  const { count } = await tx.attachment.updateMany({
    where: {
      id: { in: claim.ids },
      orderId: claim.orderId,
      uploadedBy: claim.uploadedBy,
      messageId: null,
      commentId: null,
      designResponseId: null,
      adjustmentId: null,
      issueId: null,
      feedbackId: null,
    },
    data: target,
  });
  if (count !== new Set(claim.ids).size) throw new AppError("VALIDATION_ERROR", "One of the attachments couldn’t be used. Upload it again.");
}

/**
 * Create a comment or a reply. A reply takes its thread's context and
 * visibility; the customer can only reply to threads they can see.
 */
export async function createComment(
  db: Db,
  args: {
    orderId: string;
    author: { type: Audience; id: string | null; name: string };
    input: z.infer<typeof commentInput>;
  },
) {
  const { orderId, author, input } = args;
  const existing = await db.comment.findUnique({ where: { orderId_clientKey: { orderId, clientKey: input.client_key } }, include: commentInclude });
  if (existing) {
    const thread = existing.parentId ? await db.comment.findUniqueOrThrow({ where: { id: existing.parentId }, include: commentInclude }) : existing;
    const ctx = await resolveContext(db, orderId, { type: thread.contextType as CommentContext, id: thread.contextId, version: thread.designVersion }, author.type);
    return { comment: existing, thread, context: ctx, created: false };
  }

  let parent: ThreadRow | null = null;
  if (input.parent_id) {
    parent = await db.comment.findFirst({ where: { id: input.parent_id, orderId, parentId: null }, include: commentInclude });
    if (!parent || (author.type === "customer" && parent.visibility !== "customer")) throw new AppError("RESOURCE_NOT_FOUND", "That comment isn’t available.");
  }
  const ctx = parent
    ? await resolveContext(db, orderId, { type: parent.contextType as CommentContext, id: parent.contextId, version: parent.designVersion }, author.type)
    : await resolveContext(db, orderId, { type: input.context_type!, id: input.context_id, version: input.version }, author.type);
  const visibility = parent ? parent.visibility : author.type === "customer" ? "customer" : (input.visibility ?? "customer");

  const comment = await db.$transaction(async (tx) => {
    const c = await tx.comment.create({
      data: {
        orderId,
        contextType: ctx.type,
        contextId: ctx.id,
        designVersion: ctx.version,
        authorType: author.type,
        authorId: author.id,
        authorName: author.name,
        body: input.body,
        visibility,
        clientKey: input.client_key,
        parentId: parent?.id ?? null,
      },
    });
    await claimAttachments(tx, { orderId, ids: input.attachment_ids, uploadedBy: author.type }, { commentId: c.id });
    return tx.comment.findUniqueOrThrow({ where: { id: c.id }, include: commentInclude });
  });
  const thread = parent ? await db.comment.findUniqueOrThrow({ where: { id: parent.id }, include: commentInclude }) : comment;
  return { comment, thread, context: ctx, created: true };
}
