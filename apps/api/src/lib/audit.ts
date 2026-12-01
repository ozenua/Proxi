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

/** Best-effort: an audit write failure must not fail the user's action. */
export async function audit(db: Db, input: AuditInput): Promise<void> {
  try {
    await db.activityEvent.create({
      data: { ...input, metadata: input.metadata ? JSON.stringify(input.metadata) : null },
    });
  } catch (err) {
    console.error("audit write failed", { eventType: input.eventType, err });
  }
}
