import type { BadgeTone } from "@/components/ui/Badge";

export type OrderStatus = "draft" | "active" | "completed" | "archived" | "restricted";

export type OrderSummary = {
  id: string;
  reference: string;
  title: string | null;
  status: OrderStatus;
  steps_done: number;
  steps_total: number;
  next_step: string | null;
  customer: { id: string; name: string; email: string };
  created_at: string;
  updated_at: string;
};

export type Phone = { dial: string; number: string } | null;

export type CustomerDetails = {
  id: string;
  first_name: string;
  last_name: string | null;
  email: string;
  phone: Phone;
  whatsapp: Phone;
  notes: string | null;
};

export type ExistingCustomer = CustomerDetails & { order_count: number };

export type Overview = {
  customers: number;
  orders: Record<OrderStatus, number>;
  draft: OrderSummary | null;
  recent_orders: OrderSummary[];
};

export type OrdersPage = { orders: OrderSummary[]; page: number; page_size: number; total: number };

export const ORDER_STATUS_UI: Record<OrderStatus, { label: string; tone: BadgeTone }> = {
  draft: { label: "Draft", tone: "neutral" },
  active: { label: "Active", tone: "success" },
  completed: { label: "Completed", tone: "info" },
  archived: { label: "Archived", tone: "neutral" },
  restricted: { label: "Restricted", tone: "warning" },
};

/** Mirrors apps/api/src/lib/phone.ts. NG is the default. */
export const DIAL_CODES = [
  { dial: "+234", country: "NG", name: "Nigeria", digits: 10 },
  { dial: "+233", country: "GH", name: "Ghana", digits: 9 },
  { dial: "+254", country: "KE", name: "Kenya", digits: 9 },
  { dial: "+27", country: "ZA", name: "South Africa", digits: 9 },
  { dial: "+44", country: "GB", name: "United Kingdom", digits: 10 },
  { dial: "+1", country: "US", name: "United States / Canada", digits: 10 },
] as const;

/** Client-side mirror of the API phone rule; returns an error message or null. */
export function phoneError(phone: Phone, label: string): string | null {
  if (!phone) return null;
  let digits = phone.number.replace(/\D/g, "");
  if (!digits) return null;
  if (/[^\d\s()+-]/.test(phone.number)) return `Enter a valid ${label}.`;
  if (digits.startsWith("0")) digits = digits.slice(1);
  const expected = DIAL_CODES.find((d) => d.dial === phone.dial)?.digits ?? 10;
  if (digits.length < expected) return `This ${label} looks incomplete.`;
  if (digits.length > expected) return `This ${label} has too many digits.`;
  return null;
}

/** Groups national digits for reading: 10 → "803 114 2290", 9 → "24 412 3456". */
export function groupDigits(digits: string) {
  if (digits.length === 10) return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
  if (digits.length === 9) return `${digits.slice(0, 2)} ${digits.slice(2, 5)} ${digits.slice(5)}`;
  return digits;
}

export function formatPhone(phone: Phone) {
  return phone ? `${phone.dial} ${groupDigits(phone.number)}` : "";
}

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
];

/** "just now", "2 hours ago", "yesterday"… */
export function timeAgo(iso: string, now = Date.now()) {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

export function orderTitle(order: Pick<OrderSummary, "title">) {
  return order.title || "Untitled order";
}
