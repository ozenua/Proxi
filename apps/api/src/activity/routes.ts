import { Prisma, type ActivityEvent } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Deps } from "../app.js";
import { requireUser } from "../auth/session.js";
import { AppError } from "../lib/errors.js";
import { ok, parse } from "../lib/http.js";
import { isMutedInApp, mutedInApp } from "../settings/notifications.js";

/**
 * Workspace Activity (dev notes §6): one timeline of what happened across the
 * designer's orders and customers, built from the existing audit events.
 * Read state is per designer (ActivityRead + User.activityReadAllAt) and
 * never changes the event. Sign-in and link-check events are security
 * records, not activity, so they are left out.
 */

export const CATEGORIES = ["orders", "customers", "designs", "production", "messages", "fittings", "payments", "collection", "workspace"] as const;
type Category = (typeof CATEGORIES)[number];

/** Event-type prefixes per category. Order matters: first match wins. */
const PREFIXES: Record<Category, string[]> = {
  designs: ["design."],
  production: ["stage."],
  messages: ["message.", "comment."],
  fittings: ["fitting.", "adjustment."],
  payments: ["payment.", "pricing."],
  collection: ["fulfillment."],
  customers: ["customer.", "customer_access."],
  workspace: ["workspace."],
  orders: ["order.", "garment.", "measurements."],
};

const HIDDEN_PREFIXES = ["auth.", "account.", "customer_access.validate."];
const HIDDEN_TYPES = ["customer_access.preview_opened"];

const TITLES: Record<string, string> = {
  "order.draft_created": "Draft order started",
  "order.draft_deleted": "Draft order deleted",
  "order.published": "Order created",
  "order.updated": "Order details updated",
  "order.completed": "Order completed",
  "order.reopened": "Order reopened",
  "order.archived": "Order archived",
  "order.restored": "Order restored",
  "garment.added": "Garment added",
  "garment.updated": "Garment updated",
  "garment.archived": "Garment archived",
  "garment.restored": "Garment restored",
  "measurements.updated": "Measurements updated",
  "measurements.shared": "Measurements shared",
  "measurements.unshared": "Measurements hidden",
  "customer.created": "Customer added",
  "customer.updated": "Customer details updated",
  "customer.archived": "Customer archived",
  "customer.restored": "Customer restored",
  "customer_access.invited": "Customer invited",
  "customer_access.resent": "Order link resent",
  "customer_access.link_created": "Customer link created",
  "customer_access.link_regenerated": "New customer link",
  "customer_access.link_revoked": "Customer link turned off",
  "customer_access.session_started": "Customer opened the order",
  "design.created": "Design uploaded",
  "design.version_uploaded": "New design version",
  "design.updated": "Design updated",
  "design.shared": "Design shared",
  "design.hidden": "Design hidden",
  "design.review_requested": "Design sent for approval",
  "design.review_withdrawn": "Approval request withdrawn",
  "design.approved": "Design approved",
  "design.changes_requested": "Design changes requested",
  "stage.created": "Production stage added",
  "stage.updated": "Production stage updated",
  "stage.status_changed": "Production stage moved",
  "stage.reordered": "Production stages reordered",
  "stage.removed": "Production stage removed",
  "stage.customer_update": "Production update shared",
  "message.sent": "New message",
  "comment.created": "New comment",
  "comment.internal": "Internal note",
  "fitting.created": "Fitting scheduled",
  "fitting.updated": "Fitting updated",
  "fitting.status_changed": "Fitting status changed",
  "adjustment.requested": "Alteration requested",
  "adjustment.replied": "Alteration reply",
  "adjustment.status_changed": "Alteration status changed",
  "adjustment.withdrawn": "Alteration withdrawn",
  "payment.recorded": "Payment recorded",
  "payment.corrected": "Payment corrected",
  "payment.refunded": "Payment refunded",
  "pricing.updated": "Pricing updated",
  "fulfillment.updated": "Collection details updated",
  "fulfillment.status_changed": "Collection status changed",
  "fulfillment.issue_reported": "Problem reported",
  "fulfillment.issue_resolved": "Problem resolved",
  "workspace.logo_uploaded": "Logo updated",
  "workspace.logo_removed": "Logo removed",
  "workspace.setup.business_profile_saved": "Business profile saved",
  "workspace.setup.brand_identity_saved": "Brand identity saved",
  "workspace.setup.preferences_saved": "Workspace preferences saved",
  "workspace.profile_updated": "Business profile updated",
  "workspace.preferences_updated": "Workspace preferences updated",
  "workspace.portal_defaults_updated": "Customer portal defaults updated",
  "workspace.deactivated": "Workspace deactivated",
  "workspace.reactivated": "Workspace reactivated",
  "order.portal_sections_updated": "Customer view changed",
};

/** Mirrors orders/activity.ts FALLBACK for events written before summaries existed. */
const FALLBACK_TEXT: Record<string, string> = {
  "order.draft_created": "started a draft order",
  "order.draft_deleted": "deleted a draft order",
  "order.published": "created the order",
  "customer_access.link_created": "created the customer link",
  "customer_access.link_regenerated": "generated a new customer link",
  "customer_access.link_revoked": "turned off the customer’s link",
  "customer_access.session_started": "opened the order link",
  "customer.created": "added the customer",
  "customer.updated": "updated the customer’s details",
  "customer.archived": "archived the customer",
  "customer.restored": "restored the customer",
  "workspace.profile_updated": "updated the business profile",
  "workspace.preferences_updated": "changed workspace preferences",
  "workspace.portal_defaults_updated": "changed the customer portal defaults",
  "workspace.deactivated": "deactivated the workspace",
  "workspace.reactivated": "reactivated the workspace",
};

export function categoryOf(type: string): Category {
  for (const c of Object.keys(PREFIXES) as Category[]) if (PREFIXES[c].some((p) => type.startsWith(p))) return c;
  return "orders";
}

/** Order section + link label for an event, matching the order workspace's sections. */
function target(e: ActivityEvent, category: Category): { section: string; label: string; item: string | null } {
  const item = e.entityId && e.entityId !== e.orderId && ["OrderFile", "Garment", "Adjustment", "Fitting"].includes(e.entityType ?? "") ? e.entityId : null;
  switch (category) {
    case "designs":
      return { section: "designs", label: "View design", item };
    case "production":
      return { section: "production", label: "View production", item: null };
    case "messages":
      if (e.eventType.startsWith("comment.")) {
        // Comments link to where they were left: a design, garment, fitting or the order.
        const section = { OrderFile: "designs", Garment: "garments", Fitting: "fittings" }[e.entityType ?? ""] ?? "overview";
        return { section, label: "View comment", item: section === "overview" ? null : e.entityId };
      }
      return { section: "conversations", label: "Open conversation", item: null };
    case "fittings":
      return e.eventType.startsWith("adjustment.") ? { section: "adjustments", label: "View request", item } : { section: "fittings", label: "View fitting", item };
    case "payments":
      return { section: "payments", label: "View payment history", item: null };
    case "collection":
      return { section: "fulfillment", label: "View collection", item: null };
    case "customers":
      return { section: "access", label: "View order", item: null };
    default:
      return e.eventType.startsWith("garment.") || e.eventType.startsWith("measurements.") ? { section: "garments", label: "View garment", item } : { section: "overview", label: "View order", item: null };
  }
}

function sectionPath(orderId: string, section: string, item: string | null) {
  if (section === "access") return `/orders/${orderId}?access=1`;
  const p = new URLSearchParams();
  if (section !== "overview") p.set("section", section);
  if (item) p.set("item", item);
  const q = p.toString();
  return q ? `/orders/${orderId}?${q}` : `/orders/${orderId}`;
}

type Snapshot = { summary?: string; order_ref?: string; order_title?: string | null; customer_id?: string; customer_name?: string };
function meta(e: ActivityEvent): Snapshot {
  try {
    return e.metadata ? (JSON.parse(e.metadata) as Snapshot) : {};
  } catch {
    return {};
  }
}

const filters = z.object({
  q: z.string().trim().max(100).default(""),
  category: z.enum(["all", ...CATEGORIES]).default("all"),
  who: z.enum(["anyone", "me", "customer"]).default("anyone"),
  customer_id: z.string().max(64).optional(),
  order_id: z.string().max(64).optional(),
  /** The browser sends its own local day boundaries, so "Today" means the designer's today. */
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  before: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
type Filters = z.infer<typeof filters>;

export function activityRoutes({ db }: Deps) {
  return async function (app: FastifyInstance) {
    app.addHook("preHandler", requireUser(db));

    /** Everything shown in Activity for this workspace, before any filter. */
    function visible(businessId: string): Prisma.ActivityEventWhereInput {
      return { businessId, NOT: [...HIDDEN_PREFIXES.map((p) => ({ eventType: { startsWith: p } })), { eventType: { in: HIDDEN_TYPES } }] };
    }

    function inRange(f: Pick<Filters, "from" | "to">): Prisma.ActivityEventWhereInput {
      return f.from || f.to ? { createdAt: { ...(f.from ? { gte: new Date(f.from) } : {}), ...(f.to ? { lt: new Date(f.to) } : {}) } } : {};
    }

    async function where(businessId: string, userId: string, f: Filters): Promise<Prisma.ActivityEventWhereInput> {
      const and: Prisma.ActivityEventWhereInput[] = [visible(businessId), inRange(f)];
      if (f.category !== "all") {
        // Earlier categories own overlapping prefixes (none overlap today, but keep it exact).
        and.push({ OR: PREFIXES[f.category].map((p) => ({ eventType: { startsWith: p } })) });
      }
      if (f.who === "me") and.push({ actorType: "user", actorId: userId });
      if (f.who === "customer") and.push({ actorType: "customer" });
      if (f.order_id) and.push({ orderId: f.order_id });
      if (f.customer_id) {
        const orders = await db.order.findMany({ where: { businessId, customerId: f.customer_id }, select: { id: true } });
        and.push({ OR: [{ orderId: { in: orders.map((o) => o.id) } }, { entityType: "Customer", entityId: f.customer_id }, { metadata: { contains: `"customer_id":"${f.customer_id.replace(/"/g, "")}"` } }] });
      }
      if (f.q) {
        const q = f.q;
        const [orders, customers] = await Promise.all([
          db.order.findMany({ where: { businessId, OR: [{ reference: { contains: q, mode: "insensitive" } }, { title: { contains: q, mode: "insensitive" } }] }, select: { id: true }, take: 200 }),
          db.customer.findMany({ where: { businessId, OR: [{ firstName: { contains: q, mode: "insensitive" } }, { lastName: { contains: q, mode: "insensitive" } }] }, select: { id: true, orders: { select: { id: true } } }, take: 200 }),
        ]);
        const orderIds = [...orders.map((o) => o.id), ...customers.flatMap((c) => c.orders.map((o) => o.id))];
        const typeMatches = Object.entries(TITLES)
          .filter(([, t]) => t.toLowerCase().includes(q.toLowerCase()))
          .map(([type]) => type);
        // Summaries and snapshots (order ref, customer name) live in the JSON
        // metadata; match their values only, never the key names.
        const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        const textHits = await db.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT id FROM "ActivityEvent"
          WHERE "businessId" = ${businessId} AND metadata IS NOT NULL
            AND (metadata::jsonb->>'summary' ILIKE ${like} OR metadata::jsonb->>'order_ref' ILIKE ${like}
              OR metadata::jsonb->>'order_title' ILIKE ${like} OR metadata::jsonb->>'customer_name' ILIKE ${like})
          ORDER BY "createdAt" DESC LIMIT 2000`);
        and.push({
          OR: [
            { id: { in: textHits.map((r) => r.id) } },
            { orderId: { in: orderIds } },
            { entityType: "Customer", entityId: { in: customers.map((c) => c.id) } },
            { eventType: { in: typeMatches } },
          ],
        });
      }
      return { AND: and };
    }

    /** Items you did yourself are never "unread". */
    /** Rows turned off "In-app" in Settings → Notifications never count as unread either. */
    function unreadWhere(businessId: string, userId: string, readAllAt: Date | null, prefs: Prisma.JsonValue | null): Prisma.ActivityEventWhereInput {
      const muted = mutedInApp(prefs);
      return {
        AND: [
          visible(businessId),
          { NOT: { actorType: "user", actorId: userId } },
          readAllAt ? { createdAt: { gt: readAllAt } } : {},
          { reads: { none: { userId } } },
          ...(muted.length ? [{ NOT: { OR: muted } }] : []),
        ],
      };
    }

    async function me(request: FastifyRequest) {
      const u = request.user!;
      const user = await db.user.findUniqueOrThrow({ where: { id: u.userId }, select: { activityReadAllAt: true, notificationPrefs: true } });
      return { userId: u.userId, businessId: u.businessId, readAllAt: user.activityReadAllAt, prefs: user.notificationPrefs };
    }

    app.get("/activity", async (request) => {
      const f = parse(filters, request.query);
      const { userId, businessId, readAllAt, prefs } = await me(request);
      const w = await where(businessId, userId, f);
      const rows = await db.activityEvent.findMany({
        where: f.before ? { AND: [w, { createdAt: { lt: new Date(f.before) } }] } : w,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: f.limit + 1,
        include: { reads: { where: { userId }, select: { userId: true } } },
      });
      const page = rows.slice(0, f.limit);

      // Resolve live names; fall back to the snapshot when the record is gone.
      const orderIds = [...new Set(page.map((e) => e.orderId).filter((x): x is string => Boolean(x)))];
      const customerIds = [...new Set(page.flatMap((e) => [e.entityType === "Customer" ? e.entityId : null, e.actorType === "customer" ? e.actorId : null]).filter((x): x is string => Boolean(x)))];
      const userIds = [...new Set(page.filter((e) => e.actorType === "user" && e.actorId).map((e) => e.actorId!))];
      const [orders, customers, users] = await Promise.all([
        db.order.findMany({ where: { id: { in: orderIds }, businessId }, select: { id: true, reference: true, title: true, status: true, customerId: true, customer: { select: { id: true, firstName: true, lastName: true, archivedAt: true } } } }),
        db.customer.findMany({ where: { id: { in: customerIds }, businessId }, select: { id: true, firstName: true, lastName: true, archivedAt: true } }),
        db.user.findMany({ where: { id: { in: userIds }, businessId }, select: { id: true, firstName: true, lastName: true } }),
      ]);
      const orderMap = new Map(orders.map((o) => [o.id, o]));
      const customerMap = new Map([...customers, ...orders.map((o) => o.customer)].map((c) => [c.id, c]));
      const userMap = new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim()]));
      const name = (c: { firstName: string; lastName: string | null }) => `${c.firstName} ${c.lastName ?? ""}`.trim();

      const events = page.map((e) => {
        const m = meta(e);
        const category = categoryOf(e.eventType);
        const order = e.orderId ? orderMap.get(e.orderId) : undefined;
        const customerId = order?.customerId ?? m.customer_id ?? (e.entityType === "Customer" ? e.entityId : null) ?? null;
        const customer = customerId ? customerMap.get(customerId) : undefined;
        const isMe = e.actorType === "user" && e.actorId === userId;
        const actorName =
          e.actorType === "customer"
            ? (customer && name(customer)) || m.customer_name || "The customer"
            : e.actorType === "user"
              ? isMe
                ? "You"
                : (e.actorId && userMap.get(e.actorId)) || "A team member"
              : "Proxi";
        const orderRef = order?.reference ?? m.order_ref ?? null;
        const orderState = !orderRef && !e.orderId ? null : !order ? "removed" : order.status === "archived" ? "archived" : order.status === "draft" ? "draft" : "active";

        let action: { label: string; href: string } | null = null;
        if (order && orderState !== "draft") {
          const t = target(e, category);
          action = orderState === "archived" ? { label: "View archived order", href: `/orders/${order.id}` } : { label: t.label, href: sectionPath(order.id, t.section, t.item) };
        } else if (order && orderState === "draft") {
          action = { label: "Continue draft", href: `/orders/${order.id}` };
        } else if (!e.orderId && category === "customers" && customer) {
          action = { label: customer.archivedAt ? "View archived customer" : "View customer", href: `/customers/${customer.id}` };
        } else if (category === "workspace") {
          action = { label: "Open settings", href: "/settings" };
        }

        return {
          id: e.id,
          type: e.eventType,
          category,
          title: TITLES[e.eventType] ?? e.eventType.replace(/[._]/g, " ").replace(/^\w/, (c) => c.toUpperCase()),
          description: `${actorName} ${m.summary ?? FALLBACK_TEXT[e.eventType] ?? e.eventType.replace(/[._]/g, " ")}`,
          actor: { type: e.actorType, name: actorName, is_me: isMe },
          order: orderRef || e.orderId ? { id: order?.id ?? null, reference: orderRef, title: order?.title ?? m.order_title ?? null, state: orderState } : null,
          customer: customerId ? { id: customer ? customerId : null, name: (customer && name(customer)) || m.customer_name || null, archived: Boolean(customer?.archivedAt) } : null,
          action,
          read: isMe || (readAllAt ? e.createdAt <= readAllAt : false) || e.reads.length > 0 || isMutedInApp(prefs, e.eventType),
          created_at: e.createdAt.toISOString(),
        };
      });

      // Summary cards follow the date range only, not the other filters.
      const range = { AND: [visible(businessId), inRange(f)] };
      const [total, customerCount, orderCount, unread] = await Promise.all([
        db.activityEvent.count({ where: range }),
        db.activityEvent.count({ where: { AND: [range, { actorType: "customer" }] } }),
        db.activityEvent.count({ where: { AND: [range, { orderId: { not: null } }, { actorType: { not: "customer" } }] } }),
        db.activityEvent.count({ where: unreadWhere(businessId, userId, readAllAt, prefs) }),
      ]);

      return ok(request, { events, has_more: rows.length > f.limit, summary: { total, customer_interactions: customerCount, order_updates: orderCount }, unread });
    });

    app.get("/activity/unread", async (request) => {
      const { userId, businessId, readAllAt, prefs } = await me(request);
      return ok(request, { unread: await db.activityEvent.count({ where: unreadWhere(businessId, userId, readAllAt, prefs) }) });
    });

    /** Opening an item marks it read for this designer only. */
    app.post("/activity/:eventId/read", async (request) => {
      const { eventId } = parse(z.object({ eventId: z.string().min(1).max(64) }), request.params);
      const { userId, businessId } = await me(request);
      const event = await db.activityEvent.findFirst({ where: { AND: [visible(businessId), { id: eventId }] }, select: { id: true } });
      if (!event) throw new AppError("RESOURCE_NOT_FOUND", "That activity item isn’t available.");
      await db.activityRead.upsert({ where: { userId_eventId: { userId, eventId } }, create: { userId, eventId }, update: {} });
      return ok(request, { read: true });
    });

    app.post("/activity/read-all", async (request) => {
      const { userId } = await me(request);
      const now = new Date();
      await db.user.update({ where: { id: userId }, data: { activityReadAllAt: now } });
      // Older per-item receipts are covered by the timestamp now.
      await db.activityRead.deleteMany({ where: { userId, event: { createdAt: { lte: now } } } });
      return ok(request, { read_all_at: now.toISOString(), unread: 0 });
    });
  };
}
