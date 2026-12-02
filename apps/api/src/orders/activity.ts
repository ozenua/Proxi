import type { ActivityEvent } from "@prisma/client";

/**
 * Turns audit events into readable lines for the designer's Activity views.
 * Newer events carry a `summary` written when the change happened; older
 * event types fall back to this table. Raw tokens are never stored, so
 * nothing sensitive can surface here.
 */
const FALLBACK: Record<string, string> = {
  "order.draft_created": "started this order",
  "order.draft_deleted": "deleted a draft order",
  "order.published": "published the order",
  "customer_access.link_created": "created the customer link",
  "customer_access.link_regenerated": "generated a new customer link",
  "customer_access.link_revoked": "turned off the customer’s link",
  "customer_access.session_started": "opened the order link",
  "customer_access.validate.revoked": "tried to open a link that was turned off",
  "customer_access.validate.expired": "tried to open an expired link",
  "customer_access.validate.order_unavailable": "tried to open the order while it was unavailable",
  "customer.created": "added the customer",
  "customer.updated": "updated the customer’s details",
  "customer.archived": "archived the customer",
  "customer.restored": "restored the customer",
};

/** Which order section an event belongs to, so the UI can link to it. */
function sectionFor(e: Pick<ActivityEvent, "eventType" | "entityType">) {
  const t = e.eventType;
  if (e.entityType === "OrderFile" || t.startsWith("design.")) return "designs";
  if (e.entityType === "Garment" || t.startsWith("garment.") || t.startsWith("measurements.")) return "garments";
  if (e.entityType === "ProductionStage" || t.startsWith("stage.")) return "production";
  if (e.entityType === "Message" || t.startsWith("message.")) return "conversations";
  if (e.entityType === "Adjustment" || t.startsWith("adjustment.")) return "adjustments";
  if (e.entityType === "Fitting" || t.startsWith("fitting.")) return "fittings";
  if (e.entityType === "Payment" || t.startsWith("payment.") || t.startsWith("pricing.")) return "payments";
  if (e.entityType === "FulfillmentIssue" || t.startsWith("fulfillment.")) return "fulfillment";
  if (t.startsWith("customer_access.")) return "access";
  return "overview";
}

const ITEM_SECTIONS = new Set(["designs", "garments", "adjustments", "fittings"]);

export function eventView(e: ActivityEvent, names: Map<string, string>) {
  let summary: string | null = null;
  try {
    summary = e.metadata ? ((JSON.parse(e.metadata) as { summary?: string }).summary ?? null) : null;
  } catch {
    summary = null;
  }
  const actor =
    e.actorType === "customer"
      ? (e.actorId && names.get(e.actorId)) || "The customer"
      : e.actorType === "user"
        ? (e.actorId && names.get(e.actorId)) || "A team member"
        : e.actorType === "system"
          ? "Proxi"
          : "Someone";
  const section = sectionFor(e);
  return {
    id: e.id,
    type: e.eventType,
    actor: { type: e.actorType, name: actor },
    text: summary ?? FALLBACK[e.eventType] ?? e.eventType.replace(/[._]/g, " "),
    // Customer-visible vs internal: the UI labels each event.
    visibility: e.customerVisible ? "customer" : "internal",
    section,
    item: ITEM_SECTIONS.has(section) && e.entityId && e.entityId !== e.orderId ? e.entityId : null,
    order_id: e.orderId,
    created_at: e.createdAt.toISOString(),
  };
}
