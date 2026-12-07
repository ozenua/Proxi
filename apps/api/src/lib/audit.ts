import type { Db } from "./db.js";

type AuditInput = {
  eventType: string;
  actorType: "user" | "customer" | "system" | "anonymous";
  actorId?: string | null;
  businessId?: string | null;
  orderId?: string | null;
  entityType?: string;
  entityId?: string;
  /** Never include raw tokens, passwords or codes. */
  metadata?: Record<string, unknown>;
  customerVisible?: boolean;
};

/**
 * Best-effort: an audit write failure must not fail the user's action.
 * Events about an order or a customer also keep a small snapshot (order
 * reference and title, customer name) so the Activity timeline still reads
 * correctly after the order is renamed, archived or deleted.
 */
export async function audit(db: Db, input: AuditInput): Promise<void> {
  try {
    const snapshot = await snapshotFor(db, input);
    const metadata = input.metadata || snapshot ? { ...snapshot, ...input.metadata } : null;
    await db.activityEvent.create({
      data: { ...input, metadata: metadata ? JSON.stringify(metadata) : null },
    });
  } catch (err) {
    console.error("audit write failed", { eventType: input.eventType, err });
  }
}

/** Display-only context: no contact details, nothing sensitive. */
async function snapshotFor(db: Db, input: AuditInput): Promise<Record<string, unknown> | null> {
  if (!input.businessId) return null;
  if (input.orderId) {
    const order = await db.order.findFirst({ where: { id: input.orderId, businessId: input.businessId }, select: { reference: true, title: true, customerId: true, customer: { select: { firstName: true, lastName: true } } } });
    if (!order) return null;
    return { order_ref: order.reference, order_title: order.title, customer_id: order.customerId, customer_name: fullName(order.customer) };
  }
  if (input.entityType === "Customer" && input.entityId) {
    const customer = await db.customer.findFirst({ where: { id: input.entityId, businessId: input.businessId }, select: { firstName: true, lastName: true } });
    return customer ? { customer_id: input.entityId, customer_name: fullName(customer) } : null;
  }
  return null;
}

function fullName(c: { firstName: string; lastName: string | null }) {
  return `${c.firstName} ${c.lastName ?? ""}`.trim();
}
