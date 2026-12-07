/**
 * Designer workspace: order detail and customers (Orders & Customers PRD).
 * Shapes mirror apps/api/src/orders/workspace.ts and customers/routes.ts.
 */
import type { BadgeTone } from "@/components/ui/Badge";
import type { OrderStatus, Phone } from "./orders";
import type { PaymentSummary } from "./order-flow";

export type Attachment = { id: string; file_name: string; mime: string; size: number; uploaded_by: string; url: string };

export type AccessState = "not_invited" | "invited" | "link_active" | "revoked" | "expired";

export type OrderHeader = {
  id: string;
  reference: string;
  title: string | null;
  status: OrderStatus;
  occasion: string | null;
  description: string | null;
  created_at: string;
  published_at: string | null;
  updated_at: string;
  expected_completion: string | null;
  archived_at: string | null;
  completed_at: string | null;
  currency: string;
  garment_count: number;
  payments: PaymentSummary;
  access: AccessState;
  badges: { conversations: number; designs: number; adjustments: number; fulfillment: number };
  read_only: boolean;
  customer: { id: string; name: string; email: string; phone: Phone; archived: boolean };
};

export type PendingAction = { type: string; title: string; detail: string; section: Section; item: string | null; priority: number; at: string };

export type ActivityItem = {
  id: string;
  type: string;
  actor: { type: string; name: string };
  text: string;
  visibility: "customer" | "internal";
  section: Section | "access" | "overview";
  item: string | null;
  order_id: string | null;
  created_at: string;
};

export type Progress = { percent: number; completed: number; total: number; current: { name: string; status: string } | null } | null;

export type OrderOverview = {
  summary: { occasion: string | null; description: string | null; created_at: string; expected_completion: string | null; currency: string; payments: PaymentSummary };
  garments: Array<{ id: string; name: string; category: string; type: string; quantity: number; image: string | null }>;
  production: { progress: Progress; configured: boolean; on_hold: boolean; overdue: string[]; upcoming: Array<{ id: string; name: string; expected_date: string | null }> };
  collaboration: {
    latest_message: { sender: "designer" | "customer"; body: string; created_at: string } | null;
    unread_messages: number;
    awaiting_approval: number;
    changes_requested: number;
    adjustments_pending: number;
    open_issues: number;
    designs: number;
    upcoming_fittings: FittingSummary[];
  };
  pending_actions: PendingAction[];
  recent_activity: ActivityItem[];
};

export type GarmentRow = {
  id: string;
  name: string;
  category: string;
  type: string;
  quantity: number;
  price: number | null;
  description: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  image?: string | null;
  design_count?: number;
  adjustment_count?: number;
  fitting_count?: number;
};

export type Measurements = { shared: boolean; profile: { id: string; version: number; values: Record<string, number>; unit: "in" | "cm"; notes: string | null; created_at: string } | null };

export type DesignStatus = "draft" | "shared" | "awaiting" | "approved" | "changes_requested";

export type DesignSummary = {
  id: string;
  title: string;
  kind: "image" | "document";
  mime: string;
  version: number;
  visibility: "customer" | "business";
  status: DesignStatus;
  url: string;
  created_at: string;
  updated_at: string;
  garment?: { id: string; name: string } | null;
  latest_feedback?: { kind: string; body: string | null; created_at: string } | null;
};

export type DesignDetail = DesignSummary & {
  description: string | null;
  designer_note: string | null;
  internal_note: string | null;
  file_name: string;
  garment: { id: string; name: string } | null;
  versions: Array<{ version: number; file_name: string; mime: string; size: number; note: string | null; created_at: string; url: string; approved_at: string | null; state: DesignStatus | "superseded" }>;
  responses: Array<{ id: string; kind: "approval" | "change_request" | "feedback"; version: number; body: string | null; affected_area: string | null; created_at: string; attachments: Attachment[] }>;
};

export type StageRow = {
  id: string;
  position: number;
  name: string;
  description: string | null;
  status: "not_started" | "in_progress" | "completed" | "on_hold" | "skipped";
  overdue: boolean;
  expected_date: string | null;
  completed_at: string | null;
  visible: boolean;
  note: string | null;
  customer_update: string | null;
  hold_reason: string | null;
};

export type MessageRef = { id: string; sender: "designer" | "customer"; sender_name: string; body: string };
export type Message = {
  id: string;
  sender: "designer" | "customer";
  sender_name: string;
  body: string;
  client_key: string | null;
  created_at: string;
  attachments: Attachment[];
  reply_to: MessageRef | null;
};
/** Thread read markers: own messages created at or before other_read_at have been seen. */
export type ReadState = { other_read_at: string | null; my_read_at: string | null };

export type CommentContextType = "order" | "garment" | "design" | "fitting";
export type CommentEntry = {
  id: string;
  author: { type: "designer" | "customer"; name: string; is_me: boolean };
  body: string;
  visibility: "customer" | "internal";
  client_key: string | null;
  created_at: string;
  attachments: Attachment[];
};
export type CommentThread = CommentEntry & {
  context: { type: CommentContextType; id: string; version: number | null; label: string | null };
  replies: CommentEntry[];
  last_activity_at: string;
  awaiting_reply: boolean;
};

export type InboxItem = {
  order: { id: string; reference: string; title: string | null; status: OrderStatus };
  customer: { id: string; name: string };
  last_message: { sender: "designer" | "customer"; body: string; has_attachments: boolean; created_at: string } | null;
  unread_count: number;
  comments_awaiting_reply: number;
  last_activity_at: string;
};
export type InboxTotals = { unread_conversations: number; unread_messages: number; comments_awaiting_reply: number };

export type AdjustmentStatus = "submitted" | "under_review" | "awaiting_clarification" | "accepted" | "in_progress" | "completed" | "declined" | "withdrawn";

export type AdjustmentRow = {
  id: string;
  title: string;
  status: AdjustmentStatus;
  garment: { id: string; name: string } | null;
  fitting: { id: string; title: string } | null;
  created_at: string;
  updated_at: string;
  description: string;
  attachment_count: number;
  needs_response: boolean;
};

export type AdjustmentDetail = Omit<AdjustmentRow, "attachment_count" | "fitting"> & {
  fitting: { id: string; title: string; starts_at: string } | null;
  allowed_statuses: AdjustmentStatus[];
  notes: Array<{ id: string; author: "designer" | "customer"; body: string | null; status: AdjustmentStatus | null; created_at: string }>;
  attachments: Attachment[];
};

export type FittingSummary = { id: string; title: string; starts_at: string; location: string | null; status: "scheduled" | "completed" | "cancelled" };
export type Fitting = FittingSummary & { instructions: string | null; internal_note: string | null; visible: boolean; garments: Array<{ id: string; name: string }>; updated_at: string };

export type PaymentRecord = { id: string; amount: number; kind: "payment" | "overpayment" | "correction" | "refund"; method: string; reference: string | null; note: string | null; received_at: string | null; corrects_id: string | null; recorded_at: string };
export type Payments = { currency: string; deposit_due: string | null; summary: PaymentSummary; breakdown: Array<{ name: string; quantity: number; amount: number }>; payments: PaymentRecord[] };

export type Fulfillment = {
  method: "collection" | "delivery" | null;
  status: "not_ready" | "ready" | "out_for_delivery" | "delivered";
  date: string | null;
  window: string | null;
  address: string | null;
  address_visible: boolean;
  instructions: string | null;
  tracking_reference: string | null;
  receipt_confirmed_at: string | null;
  open_issues: number;
  issues: Array<{ id: string; description: string; status: "open" | "resolved"; resolution: string | null; resolved_at: string | null; created_at: string; attachments: Attachment[] }>;
};

export type Access = {
  active: boolean;
  state: AccessState;
  invitation_status: "not_sent" | "sent" | "failed";
  invitation_sent_at: string | null;
  link_created_at: string | null;
  link_expires_at: string | null;
  last_opened_at: string | null;
  revoked_at: string | null;
  email: string;
};

// ── Customers ─────────────────────────────────────────────────────────

export type LatestOrder = { id: string; reference: string; title: string | null; status: OrderStatus; created_at: string } | null;

export type CustomerRow = {
  id: string;
  first_name: string;
  last_name: string | null;
  email: string;
  phone: Phone;
  whatsapp: Phone;
  notes: string | null;
  created_at: string;
  archived_at: string | null;
  order_count: number;
  latest_order: LatestOrder;
};

export type CustomersPage = { customers: CustomerRow[]; page: number; page_size: number; total: number };

export type CustomerProfile = CustomerRow & {
  updated_at: string;
  open_order_count: number;
  open_orders: Array<{ id: string; reference: string; title: string | null; status: OrderStatus; steps_done: number; expected_completion: string | null }>;
};

export type CustomerOrder = {
  id: string;
  reference: string;
  title: string | null;
  status: OrderStatus;
  steps_done: number;
  created_at: string;
  updated_at: string;
  expected_completion: string | null;
  garment_count: number;
  garments: string[];
  currency: string;
  payments: PaymentSummary;
};

export type DuplicateMatch = CustomerRow & { matched_on: "email" | "phone"; archived: boolean };

// ── Sections & labels ─────────────────────────────────────────────────

export const SECTIONS = [
  { id: "overview", label: "Overview" },
  { id: "garments", label: "Garments" },
  { id: "production", label: "Production" },
  { id: "messages", label: "Messages" },
  { id: "payments", label: "Payments" },
] as const;
export type Section =
  | (typeof SECTIONS)[number]["id"]
  | "designs"
  | "conversations"
  | "adjustments"
  | "fittings"
  | "fulfillment"
  | "activity";

export function canonicalSection(section: string | null): Section {
  if (section === "conversations" || section === "messages") return "messages";
  if (section === "designs" || section === "garments") return "garments";
  if (section === "adjustments" || section === "fittings" || section === "fulfillment" || section === "production") return "production";
  if (section === "payments") return "payments";
  return "overview";
}

export function sectionHref(orderId: string, section: string, item?: string | null, sub?: string | null) {
  if (section === "access") return `/orders/${orderId}?access=1`;
  if (section === "activity") return `/activity?order=${encodeURIComponent(orderId)}`;

  const canonical = canonicalSection(section);
  let resolvedSub = sub ?? null;
  if (!resolvedSub && section === "designs") resolvedSub = "design";
  if (!resolvedSub && section === "adjustments") resolvedSub = "alterations";
  if (!resolvedSub && section === "fittings") resolvedSub = "fittings";
  if (!resolvedSub && section === "fulfillment") resolvedSub = "fulfillment";

  const p = new URLSearchParams();
  if (canonical !== "overview") p.set("section", canonical);
  if (resolvedSub) p.set("sub", resolvedSub);
  if (item) p.set("item", item);
  const q = p.toString();
  return q ? `/orders/${orderId}?${q}` : `/orders/${orderId}`;
}

export const DESIGN_STATUS: Record<DesignStatus | "superseded", { label: string; tone: BadgeTone }> = {
  draft: { label: "Private draft", tone: "neutral" },
  shared: { label: "Shared", tone: "info" },
  awaiting: { label: "Awaiting review", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  changes_requested: { label: "Changes requested", tone: "error" },
  superseded: { label: "Superseded", tone: "neutral" },
};

export const ADJUSTMENT_STATUS: Record<AdjustmentStatus, { label: string; tone: BadgeTone }> = {
  submitted: { label: "Submitted", tone: "warning" },
  under_review: { label: "Under review", tone: "info" },
  awaiting_clarification: { label: "Awaiting clarification", tone: "warning" },
  accepted: { label: "Accepted", tone: "info" },
  in_progress: { label: "In progress", tone: "info" },
  completed: { label: "Completed", tone: "success" },
  declined: { label: "Declined", tone: "neutral" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
};

/** Button wording for each move a designer can make. */
export const ADJUSTMENT_ACTION: Record<AdjustmentStatus, string> = {
  submitted: "Submitted",
  under_review: "Start review",
  awaiting_clarification: "Ask for clarification",
  accepted: "Accept",
  in_progress: "Start work",
  completed: "Mark completed",
  declined: "Decline",
  withdrawn: "Withdraw",
};

export const FULFILLMENT_STATUS: Record<Fulfillment["status"], { label: string; tone: BadgeTone }> = {
  not_ready: { label: "Not ready", tone: "neutral" },
  ready: { label: "Ready", tone: "success" },
  out_for_delivery: { label: "Out for delivery", tone: "info" },
  delivered: { label: "Delivered", tone: "success" },
};

export const ACCESS_STATE: Record<AccessState, { label: string; tone: BadgeTone; blurb: string }> = {
  not_invited: { label: "Not invited", tone: "neutral", blurb: "The customer hasn’t been sent a link to this order yet." },
  invited: { label: "Invited", tone: "success", blurb: "The customer was emailed a link and can open the portal." },
  link_active: { label: "Link active", tone: "info", blurb: "A link exists but hasn’t been emailed. Share it yourself or send an invitation." },
  revoked: { label: "Access turned off", tone: "warning", blurb: "The customer’s link was turned off. They can’t open the portal." },
  expired: { label: "Link expired", tone: "warning", blurb: "The customer’s link has expired. Send a new one to restore access." },
};

export const PAYMENT_KIND: Record<PaymentRecord["kind"], string> = { payment: "Payment", overpayment: "Overpayment", correction: "Correction", refund: "Refund" };

export function dateTime(iso: string) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

export function newKey() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** ISO timestamp → value for <input type="datetime-local"> in local time. */
export function toLocalInput(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function customerName(c: { first_name: string; last_name: string | null }) {
  return [c.first_name, c.last_name].filter(Boolean).join(" ");
}
