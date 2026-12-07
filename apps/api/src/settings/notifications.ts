import type { Prisma } from "@prisma/client";

/**
 * Notification preferences (Settings → Notifications). Each row covers one or
 * more activity event types. "In-app" decides whether the event counts as
 * unread (the bell and Activity's unread dot); "Email" decides whether the
 * designer is emailed when a customer does it. Sign-in and password alerts are
 * always on.
 */
export type NotificationKey =
  | "customer_message"
  | "comments"
  | "design_approved"
  | "design_changes"
  | "order_created"
  | "production"
  | "fittings"
  | "alterations"
  | "payments"
  | "collection"
  | "delivery_issue"
  | "security";

type Row = { key: NotificationKey; group: string; label: string; types?: string[]; prefixes?: string[]; in_app: boolean; email: boolean; locked?: boolean };

export const NOTIFICATION_ROWS: Row[] = [
  { key: "customer_message", group: "Customer interactions", label: "New customer message", types: ["message.sent"], in_app: true, email: true },
  { key: "comments", group: "Customer interactions", label: "Comments & reference uploads", types: ["comment.created"], in_app: true, email: false },
  { key: "design_approved", group: "Customer interactions", label: "Design approved", types: ["design.approved"], in_app: true, email: true },
  { key: "design_changes", group: "Customer interactions", label: "Design changes requested", types: ["design.changes_requested"], in_app: true, email: true },
  { key: "order_created", group: "Orders & production", label: "New order created", types: ["order.published"], in_app: true, email: false },
  { key: "production", group: "Orders & production", label: "Order status & production milestones", prefixes: ["stage."], types: ["order.completed", "order.reopened"], in_app: true, email: false },
  { key: "fittings", group: "Fittings & alterations", label: "Fitting requests & changes", prefixes: ["fitting."], in_app: true, email: true },
  { key: "alterations", group: "Fittings & alterations", label: "Alteration requests & feedback", prefixes: ["adjustment."], in_app: true, email: true },
  { key: "payments", group: "Payments", label: "Payment recorded or updated", prefixes: ["payment."], in_app: true, email: false },
  { key: "collection", group: "Collection & delivery", label: "Collection or delivery confirmed", types: ["fulfillment.receipt_confirmed", "fulfillment.updated", "fulfillment.status_changed"], in_app: true, email: false },
  { key: "delivery_issue", group: "Collection & delivery", label: "Customer reported a delivery issue", types: ["fulfillment.issue_reported", "fulfillment.issue_resolved"], in_app: true, email: true },
  { key: "security", group: "Account & security", label: "Sign-in and password changes", in_app: true, email: true, locked: true },
];

export type NotificationPrefs = Record<NotificationKey, { in_app: boolean; email: boolean }>;

export const NOTIFICATION_KEYS = NOTIFICATION_ROWS.map((r) => r.key);

export function defaultPrefs(): NotificationPrefs {
  return Object.fromEntries(NOTIFICATION_ROWS.map((r) => [r.key, { in_app: r.in_app, email: r.email }])) as NotificationPrefs;
}

/** Stored JSON merged over the defaults; locked rows are always on. */
export function readPrefs(stored: Prisma.JsonValue | null | undefined): NotificationPrefs {
  const prefs = defaultPrefs();
  const raw = stored && typeof stored === "object" && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {};
  for (const row of NOTIFICATION_ROWS) {
    const v = raw[row.key];
    if (row.locked || !v || typeof v !== "object") continue;
    const { in_app, email } = v as { in_app?: unknown; email?: unknown };
    if (typeof in_app === "boolean") prefs[row.key].in_app = in_app;
    if (typeof email === "boolean") prefs[row.key].email = email;
  }
  return prefs;
}

export function rowFor(eventType: string): Row | undefined {
  return NOTIFICATION_ROWS.find((r) => r.types?.includes(eventType) || r.prefixes?.some((p) => eventType.startsWith(p)));
}

/** Should this designer be emailed about this customer action? Unmapped events always are. */
export function wantsEmail(stored: Prisma.JsonValue | null | undefined, eventType: string) {
  const row = rowFor(eventType);
  return row ? readPrefs(stored)[row.key].email : true;
}

/** Event filters for the rows this designer turned off in-app (those never count as unread). */
export function mutedInApp(stored: Prisma.JsonValue | null | undefined): Prisma.ActivityEventWhereInput[] {
  const prefs = readPrefs(stored);
  const out: Prisma.ActivityEventWhereInput[] = [];
  for (const row of NOTIFICATION_ROWS) {
    if (prefs[row.key].in_app) continue;
    if (row.types?.length) out.push({ eventType: { in: row.types } });
    for (const p of row.prefixes ?? []) out.push({ eventType: { startsWith: p } });
  }
  return out;
}

export function isMutedInApp(stored: Prisma.JsonValue | null | undefined, eventType: string) {
  const row = rowFor(eventType);
  return row ? !readPrefs(stored)[row.key].in_app : false;
}
