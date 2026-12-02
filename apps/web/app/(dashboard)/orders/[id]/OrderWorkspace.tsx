"use client";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { KebabMenu, Notice } from "@/components/ui/Controls";
import { Modal } from "@/components/ui/Modal";
import { api } from "@/lib/api";
import { formatDate, resumeHref } from "@/lib/order-flow";
import { ORDER_STATUS_UI, orderTitle } from "@/lib/orders";
import { ACCESS_STATE, SECTIONS, sectionHref, type OrderHeader, type Section } from "@/lib/workspace";
import { LoadError, Skeleton, useAction, useLoad } from "../../ws";
import s from "../../workspace.module.css";
import { AccessDrawer } from "./AccessDrawer";
import { EditOrderDrawer } from "./EditOrderDrawer";
import { Activity } from "./sections/Activity";
import { Adjustments } from "./sections/Adjustments";
import { Conversation } from "./sections/Conversation";
import { Designs } from "./sections/Designs";
import { Fittings } from "./sections/Fittings";
import { Fulfillment } from "./sections/Fulfillment";
import { Garments } from "./sections/Garments";
import { OrderOverviewSection } from "./sections/Overview";
import { Payments } from "./sections/Payments";
import { Production } from "./sections/Production";

type Ctx = {
  order: OrderHeader;
  /** Re-read the header (status, badges, totals) after a change. */
  refresh: () => Promise<void>;
  /** Navigate within the order, keeping it in the URL (deep-linkable). */
  go: (section: string, item?: string | null) => void;
  item: string | null;
  readOnly: boolean;
};
const OrderContext = createContext<Ctx | null>(null);
export function useOrder() {
  const ctx = useContext(OrderContext);
  if (!ctx) throw new Error("useOrder must be used inside an order");
  return ctx;
}

const BADGE_KEYS: Partial<Record<Section, keyof OrderHeader["badges"]>> = { conversations: "conversations", designs: "designs", adjustments: "adjustments", fulfillment: "fulfillment" };

/**
 * Designer order workspace (Orders & Customers PRD, Part A / WS-ORD-01…13).
 * The order lives in the route; the section and selected item live in the
 * query string so refresh, back/forward and deep links all resolve.
 */
export function OrderWorkspace() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const params = useSearchParams();
  const section = (SECTIONS.find((x) => x.id === params.get("section"))?.id ?? "overview") as Section;
  const item = params.get("item");
  const { data, setData, error, reload } = useLoad<{ order: OrderHeader }>(`/orders/${id}`);
  const [editing, setEditing] = useState(false);
  const [accessOpen, setAccessOpen] = useState(params.get("access") === "1");
  const [confirm, setConfirm] = useState<null | "archive" | "complete">(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const order = data?.order ?? null;

  const lifecycle = useAction();

  // Drafts belong to the creation flow.
  useEffect(() => {
    if (order?.status === "draft") router.replace(resumeHref({ id: order.id, steps_done: 1 }));
  }, [order, router]);

  const refresh = useCallback(async () => {
    try {
      setData(await api<{ order: OrderHeader }>(`/orders/${id}`));
    } catch {
      /* the section shows its own error */
    }
  }, [id, setData]);

  const go = useCallback((next: string, nextItem?: string | null) => router.push(sectionHref(id, next, nextItem)), [id, router]);

  // Re-applied on section changes, which otherwise reset the title from metadata.
  useEffect(() => {
    if (order) document.title = `${orderTitle(order)} · ${order.reference} · Proxi`;
  }, [order, section, item]);

  if (error) {
    const unavailable = error.status === 404;
    return (
      <div className={s.stack}>
        <Link href="/orders" className={s.back}>
          ← Orders
        </Link>
        <LoadError
          title={unavailable ? "This order isn’t available" : "We couldn’t open this order"}
          message={unavailable ? "It may have been deleted, or it belongs to another workspace." : error.message}
          retry={unavailable ? undefined : reload}
        />
      </div>
    );
  }
  if (!order || order.status === "draft") return <Skeleton rows={5} label="Loading order" />;

  const st = ORDER_STATUS_UI[order.status];
  const access = ACCESS_STATE[order.access];
  const readOnly = order.read_only;

  async function lifecycleAction(path: string, body: unknown = {}) {
    const out = await lifecycle.run(() => api<{ order: OrderHeader }>(`/orders/${id}/${path}`, { body }));
    if (out) {
      setData(out);
      setConfirm(null);
    }
  }

  async function openPreview() {
    // Opens a read-only, customer-filtered portal session in a new tab.
    const tab = window.open("about:blank", "_blank");
    const out = await lifecycle.run(() => api<{ url: string }>(`/orders/${id}/portal-preview`, { body: {} }));
    if (out) {
      // Popup blocked → open the preview here instead.
      if (tab) tab.location.href = out.url;
      else window.location.href = out.url;
    } else tab?.close();
  }

  const menu = [
    { label: "Edit order details", onSelect: () => setEditing(true), disabled: readOnly },
    { label: "Customer access…", onSelect: () => setAccessOpen(true) },
    order.status === "completed"
      ? { label: "Reopen order", onSelect: () => void lifecycleAction("status", { status: "active" }) }
      : { label: "Mark order completed", onSelect: () => setConfirm("complete"), disabled: readOnly },
    order.status === "archived"
      ? { label: "Restore from archive", onSelect: () => void lifecycleAction("restore") }
      : { label: "Archive order", onSelect: () => setConfirm("archive"), danger: true },
  ];

  const ctx: Ctx = { order, refresh, go, item, readOnly };

  return (
    <OrderContext.Provider value={ctx}>
      <nav aria-label="Breadcrumb">
        <ol className={s.crumbs}>
          <li>
            <Link href="/orders">Orders</Link>
          </li>
          <li aria-current="page">{order.reference}</li>
        </ol>
      </nav>
      <header className={s.header}>
        <div style={{ minWidth: 0 }}>
          <div className={s.row}>
            <h1 ref={heading} className={s.title} tabIndex={-1}>
              {orderTitle(order)}
            </h1>
            <Badge tone={st.tone}>{st.label}</Badge>
          </div>
          <p className={s.meta}>
            <span>{order.reference}</span>
            <span>
              for{" "}
              <Link href={`/customers/${order.customer.id}`} className={s.link}>
                {order.customer.name}
              </Link>
            </span>
            <span>Created {formatDate(order.created_at.slice(0, 10))}</span>
            {order.expected_completion && <span>Due {formatDate(order.expected_completion)}</span>}
            <button type="button" className={s.link} style={{ background: "none", border: 0, padding: 0, cursor: "pointer", font: "inherit" }} onClick={() => setAccessOpen(true)}>
              Portal: {access.label}
            </button>
          </p>
        </div>
        <div className={s.actions}>
          <Button variant="secondary" size="sm" onClick={() => void openPreview()} loading={lifecycle.busy && !confirm} loadingLabel="Opening…">
            View customer portal
          </Button>
          <KebabMenu label="More order actions" items={menu} />
        </div>
      </header>

      {lifecycle.error && !confirm && (
        <div className={s.readOnly}>
          <Notice tone="warning" title="That didn’t go through">
            {lifecycle.error}
          </Notice>
        </div>
      )}
      {order.status === "archived" && (
        <div className={s.readOnly}>
          <Notice tone="info" title="This order is archived" actions={<Button size="sm" variant="secondary" onClick={() => void lifecycleAction("restore")}>Restore</Button>}>
            It’s read-only and the customer can’t open it. Restore it to make changes.
          </Notice>
        </div>
      )}

      <nav aria-label="Order sections">
        <ul className={s.tabs}>
          {SECTIONS.map((x) => {
            const badge = BADGE_KEYS[x.id] ? order.badges[BADGE_KEYS[x.id]!] : 0;
            const active = x.id === section;
            return (
              <li key={x.id}>
                <Link href={sectionHref(order.id, x.id)} className={`${s.tab} ${active ? s.tabActive : ""}`} aria-current={active ? "page" : undefined} scroll={false}>
                  {x.label}
                  {badge > 0 && (
                    <span className={s.badge} aria-label={`${badge} need attention`}>
                      {badge}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
        <div className={s.sectionSelect}>
          <label htmlFor="order-section" className="visually-hidden">
            Order section
          </label>
          <select id="order-section" className={s.native} value={section} onChange={(e) => go(e.target.value)}>
            {SECTIONS.map((x) => {
              const badge = BADGE_KEYS[x.id] ? order.badges[BADGE_KEYS[x.id]!] : 0;
              return (
                <option key={x.id} value={x.id}>
                  {x.label}
                  {badge > 0 ? ` (${badge})` : ""}
                </option>
              );
            })}
          </select>
        </div>
      </nav>

      <div key={section}>
        {section === "overview" && <OrderOverviewSection onOpenAccess={() => setAccessOpen(true)} />}
        {section === "garments" && <Garments />}
        {section === "designs" && <Designs />}
        {section === "production" && <Production />}
        {section === "conversations" && <Conversation />}
        {section === "adjustments" && <Adjustments />}
        {section === "fittings" && <Fittings />}
        {section === "payments" && <Payments />}
        {section === "fulfillment" && <Fulfillment />}
        {section === "activity" && <Activity />}
      </div>

      <EditOrderDrawer open={editing} onClose={() => setEditing(false)} onSaved={(o) => setData({ order: o })} />
      <AccessDrawer open={accessOpen} onClose={() => setAccessOpen(false)} />

      <Modal
        open={confirm === "archive"}
        onClose={() => setConfirm(null)}
        tone="danger"
        title="Archive this order?"
        actions={
          <>
            <Button variant="secondary" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button variant="destructive" loading={lifecycle.busy} loadingLabel="Archiving…" onClick={() => void lifecycleAction("archive")}>
              Archive order
            </Button>
          </>
        }
      >
        The order becomes read-only and the customer can no longer open it. Nothing is deleted, and you can restore it later.
        {lifecycle.error && <span className={s.fieldError}> {lifecycle.error}</span>}
      </Modal>
      <Modal
        open={confirm === "complete"}
        onClose={() => setConfirm(null)}
        title="Mark this order completed?"
        actions={
          <>
            <Button variant="secondary" onClick={() => setConfirm(null)}>
              Not yet
            </Button>
            <Button loading={lifecycle.busy} loadingLabel="Saving…" onClick={() => void lifecycleAction("status", { status: "completed" })}>
              Mark completed
            </Button>
          </>
        }
      >
        {order.badges.fulfillment > 0 ? "The customer has reported a problem that’s still open. Resolve it first." : "You can reopen it later if something else comes up."}
        {lifecycle.error && <span className={s.fieldError}> {lifecycle.error}</span>}
      </Modal>
    </OrderContext.Provider>
  );
}
