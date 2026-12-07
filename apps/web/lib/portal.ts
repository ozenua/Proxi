import type { BadgeTone } from "@/components/ui/Badge";

/** Shapes returned by /api/v1/customer-portal/* (customer-visible data only). */

export type PortalBusiness = {
  name: string;
  category: string | null;
  description: string | null;
  brand_color: string | null;
  logo_url: string | null;
  /** Contact details are null unless the business made them visible (Settings → Business profile). */
  phone: string | null;
  website: string | null;
  email: string | null;
  address: string | null;
  instagram: string | null;
};

/** What this order shares with the customer (Settings → Customer portal, per-order overrides). */
export type PortalSections = { production: boolean; designs: boolean; fittings: boolean; payments: boolean; collection: boolean; measurements: boolean };

/** Nav entries that depend on a shared section. */
export const NAV_SECTION: Partial<Record<string, keyof PortalSections>> = {
  "/portal/designs": "designs",
  "/portal/production": "production",
  "/portal/payments": "payments",
  "/portal/collection": "collection",
};

export type Fitting = { id: string; title: string; starts_at: string; location: string | null; instructions: string | null; status: string };

export type Progress = {
  percent: number;
  completed: number;
  total: number;
  current: { name: string; status: string } | null;
  stages: Array<{ name: string; status: string }>;
} | null;

export type DesignSummary = { id: string; title: string; version: number; uploaded_at: string; status: DesignStatus; note: string | null; url: string; garment?: string | null };
export type DesignStatus = "shared" | "awaiting" | "approved" | "changes_requested";

export type Attachment = { id: string; file_name: string; mime: string; size: number; uploaded_by: string; url: string };

export type DesignDetail = DesignSummary & {
  description: string | null;
  responses: Array<{ id: string; kind: "approval" | "change_request" | "feedback"; version: number; body: string | null; affected_area: string | null; created_at: string; attachments: Attachment[] }>;
};

export type PortalOverview = {
  business: PortalBusiness;
  customer: { first_name: string };
  welcome: string | null;
  sections: PortalSections;
  order: { reference: string; title: string | null; occasion: string | null; order_date: string | null; expected_completion: string | null; garment_count: number; status: OrderStatus };
  progress: Progress;
  upcoming_fittings: Fitting[];
  pending_actions: Array<{ type: string; title: string; detail: string; href: string }>;
  recent_activity: Array<{ label: string; at: string }>;
  featured: {
    garment: Garment;
    position: number;
    design: DesignSummary | null;
    images: string[];
  } | null;
  badges: { designs: number; conversations: number; adjustments: number };
};

export type Garment = { id: string; name: string; category: string; type: string; quantity: number; description: string | null };

export type OrderStatus = "getting_started" | "awaiting_approval" | "in_production" | "on_hold" | "ready_for_collection" | "out_for_delivery" | "delivered" | "completed";

export const ORDER_STATUS: Record<OrderStatus, { label: string; tone: BadgeTone; blurb: (business: string) => string }> = {
  getting_started: { label: "Getting started", tone: "neutral", blurb: (b) => `${b} is preparing your order.` },
  awaiting_approval: { label: "Awaiting design approval", tone: "warning", blurb: (b) => `${b} has shared your design. Approve it or request changes so production can begin.` },
  in_production: { label: "In production", tone: "info", blurb: (b) => `${b} is making your garments.` },
  on_hold: { label: "On hold", tone: "warning", blurb: (b) => `Production is paused for now. ${b} will update you here.` },
  ready_for_collection: { label: "Ready for collection", tone: "success", blurb: () => "Your garments are finished and waiting for you." },
  out_for_delivery: { label: "Out for delivery", tone: "info", blurb: () => "Your order is on its way." },
  delivered: { label: "Delivered", tone: "success", blurb: () => "Your order has been delivered. Let us know once you have it." },
  completed: { label: "Completed", tone: "success", blurb: () => "Your order is complete. Thank you!" },
};

export const DESIGN_STATUS: Record<DesignStatus, { label: string; tone: BadgeTone }> = {
  shared: { label: "Shared", tone: "neutral" },
  awaiting: { label: "Awaiting review", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  changes_requested: { label: "Changes requested", tone: "error" },
};

export const STAGE_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  not_started: { label: "Not started", tone: "neutral" },
  in_progress: { label: "In progress", tone: "info" },
  completed: { label: "Completed", tone: "success" },
  on_hold: { label: "On hold", tone: "warning" },
  overdue: { label: "Overdue", tone: "error" },
};

export const ADJUSTMENT_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  submitted: { label: "Submitted", tone: "neutral" },
  under_review: { label: "Under review", tone: "info" },
  awaiting_clarification: { label: "Awaiting clarification", tone: "warning" },
  accepted: { label: "Accepted", tone: "info" },
  in_progress: { label: "In progress", tone: "info" },
  completed: { label: "Completed", tone: "success" },
  declined: { label: "Declined", tone: "error" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
};

export const PORTAL_NAV = [
  { href: "/portal", label: "Overview", badge: null },
  { href: "/portal/order", label: "My order", badge: null },
  { href: "/portal/designs", label: "Designs", badge: "designs" },
  { href: "/portal/production", label: "Production", badge: null },
  { href: "/portal/conversations", label: "Conversations", badge: "conversations" },
  { href: "/portal/adjustments", label: "Adjustments", badge: "adjustments" },
  { href: "/portal/payments", label: "Payments", badge: null },
  { href: "/portal/collection", label: "Collection / Delivery", badge: null },
] as const;

/** Messages for a portal session that can't continue (FE-01). */
export const SESSION_ENDED: Record<string, string> = {
  SESSION_EXPIRED: "Your session has ended. Open the link from your designer’s email to continue.",
  ACCESS_REVOKED: "This order link is no longer active. Check your email for a newer one.",
  ACCESS_EXPIRED: "This order link has expired. Ask your designer to send a new one.",
  ORDER_UNAVAILABLE: "This order isn’t available online any more. Contact your designer for details.",
};

export function shortDate(iso: string | null | undefined, withYear = true) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" }).format(new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso));
}

export function dateTime(iso: string) {
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

/** A new random key for idempotent sends. */
export function clientKey() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export type Measurements = { version: number; unit: string; values: Record<string, number> } | null;

export type OrderDetail = {
  order: { reference: string; title: string | null; occasion: string | null; order_date: string | null; expected_completion: string | null; status: OrderStatus };
  garments: Array<Garment & { status: "awaiting_approval" | "changes_requested" | "in_production" | "not_started"; images: string[] }>;
  measurements: Measurements;
};

export const GARMENT_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  not_started: { label: "Not started", tone: "neutral" },
  awaiting_approval: { label: "Awaiting approval", tone: "warning" },
  changes_requested: { label: "Changes requested", tone: "error" },
  in_production: { label: "In production", tone: "info" },
};

export type Stage = { id: string; name: string; status: string; expected_date: string | null; completed_at: string | null; update: string | null };

export type MessageRef = { id: string; sender: "customer" | "designer"; sender_name: string | null; body: string };
export type Message = {
  id: string;
  sender: "customer" | "designer";
  sender_name: string | null;
  body: string;
  client_key: string | null;
  created_at: string;
  attachments: Attachment[];
  reply_to: MessageRef | null;
};
/** Own messages created at or before other_read_at have been seen by the designer. */
export type ReadState = { other_read_at: string | null; my_read_at: string | null };

export type CommentContextType = "order" | "garment" | "design" | "fitting";
export type CommentEntry = {
  id: string;
  author: { type: "designer" | "customer"; name: string; is_me: boolean };
  body: string;
  visibility: "customer";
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

export type Adjustment = {
  id: string;
  title: string;
  description: string;
  status: string;
  garment: { id: string; name: string } | null;
  fitting: Fitting | null;
  created_at: string;
  updated_at: string;
  can_withdraw: boolean;
  notes: Array<{ id: string; author: "customer" | "designer"; body: string | null; status: string | null; created_at: string }>;
  attachments: Attachment[];
};

export type Payments = {
  currency: string;
  summary: { total: number | null; deposit_required: number | null; paid: number; balance: number | null; status: "unpaid" | "partially_paid" | "fully_paid" | "overpaid" };
  deposit_due: string | null;
  breakdown: Array<{ name: string; quantity: number; amount: number }>;
  payments: Array<{ id: string; amount: number; received_at: string | null; method: string | null; reference: string | null; kind: string | null }>;
};

export const PAYMENT_STATUS: Record<Payments["summary"]["status"], { label: string; tone: BadgeTone }> = {
  unpaid: { label: "Not paid yet", tone: "warning" },
  partially_paid: { label: "Partly paid", tone: "info" },
  fully_paid: { label: "Paid in full", tone: "success" },
  overpaid: { label: "Overpaid", tone: "info" },
};

export type Fulfillment = {
  method: "collection" | "delivery" | null;
  status: "not_ready" | "ready" | "out_for_delivery" | "delivered";
  date: string | null;
  window: string | null;
  address: string | null;
  instructions: string | null;
  tracking_reference: string | null;
  contact_phone: string | null;
  receipt_confirmed_at: string | null;
  open_issue: boolean;
  issues: Array<{ id: string; description: string; status: string; created_at: string }>;
};

export function humanize(v: string | null | undefined) {
  if (!v) return "";
  const t = v.replace(/_/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}
