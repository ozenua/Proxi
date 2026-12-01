"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { api, ApiError } from "@/lib/api";
import { resumeHref } from "@/lib/order-flow";
import { orderTitle, timeAgo, type OrderSummary, type Overview as OverviewData } from "@/lib/orders";
import { OrdersTable } from "../OrdersTable";
import t from "../orders.module.css";
import s from "./overview.module.css";

const EXPLORE_KEY = "proxi.overview.explore";

/** Overview (Figma ORD-00): first-time welcome, draft recovery, or the normal summary. */
export function Overview() {
  const [data, setData] = useState<OverviewData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [explore, setExplore] = useState(false);

  const load = useCallback(() => {
    setError(null);
    api<OverviewData>("/overview")
      .then(setData)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Something went wrong."));
  }, []);

  useEffect(() => {
    setExplore(sessionStorage.getItem(EXPLORE_KEY) === "1");
    load();
  }, [load]);

  if (error) {
    return (
      <div className={s.center}>
        <Alert title="We couldn’t load your overview">{error}</Alert>
        <Button type="button" variant="secondary" onClick={load}>
          Try again
        </Button>
      </div>
    );
  }
  if (!data) return <div className={t.skeleton} aria-busy="true" aria-label="Loading overview" />;

  const published = Object.entries(data.orders).reduce((n, [status, count]) => (status === "draft" ? n : n + count), 0);
  const firstTime = data.customers === 0 && published === 0 && !data.draft;

  // Nothing published yet: the draft card (or the welcome) is the whole page.
  if (published === 0 && data.draft) {
    return (
      <div className={s.center}>
        <h1 className="visually-hidden">Overview</h1>
        <DraftCard draft={data.draft} first onDeleted={load} />
      </div>
    );
  }
  if (firstTime && !explore) {
    return (
      <div className={s.center}>
        <section className={s.welcome} aria-labelledby="welcome-title">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/illustrations/first-customer.svg" alt="" width={220} height={150} />
          <div className={s.welcomeText}>
            <h1 id="welcome-title" className={s.display}>
              Let’s add your first customer.
            </h1>
            <p className={s.lead}>Create a customer profile and start managing their clothing orders, measurements, designs and deliveries in one place.</p>
          </div>
          <div className={s.actions}>
            <ButtonLink href="/orders/new">Add first customer</ButtonLink>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                sessionStorage.setItem(EXPLORE_KEY, "1");
                setExplore(true);
              }}
            >
              Explore dashboard
            </Button>
          </div>
        </section>
      </div>
    );
  }

  const stats = [
    { label: "Customers", value: data.customers, href: "/customers" },
    { label: "Active orders", value: data.orders.active, href: "/orders?status=active" },
    { label: "Drafts", value: data.orders.draft, href: "/orders?status=draft" },
    { label: "Completed", value: data.orders.completed, href: "/orders?status=completed" },
  ];

  return (
    <div className={s.stack}>
      <div className={t.pageHeader}>
        <h1 className={t.pageTitle}>Overview</h1>
      </div>
      {data.draft && <DraftCard draft={data.draft} onDeleted={load} />}
      <ul className={s.stats} aria-label="Summary">
        {stats.map((stat) => (
          <li key={stat.label}>
            <Link href={stat.href} className={s.stat}>
              <span className={s.statValue}>{stat.value}</span>
              <span className={s.statLabel}>{stat.label}</span>
            </Link>
          </li>
        ))}
      </ul>
      <section aria-labelledby="recent-title" className={s.section}>
        <div className={s.sectionHeader}>
          <h2 id="recent-title" className={s.sectionTitle}>
            Recent orders
          </h2>
          {data.recent_orders.length > 0 && (
            <Link href="/orders" className={s.seeAll}>
              See all orders
            </Link>
          )}
        </div>
        {data.recent_orders.length > 0 ? (
          <OrdersTable orders={data.recent_orders} caption="Recent orders" />
        ) : (
          <div className={`${t.card} ${t.empty}`}>
            <p className={t.emptyTitle}>No orders yet</p>
            <p className={t.emptyBody}>Orders you publish for your customers will show up here.</p>
            <ButtonLink href="/orders/new" variant="secondary">
              Create order
            </ButtonLink>
          </div>
        )}
      </section>
    </div>
  );
}

/** "Continue your first order" (ORD-00 draft card) with the delete confirmation. */
function DraftCard({ draft, first, onDeleted }: { draft: OrderSummary; first?: boolean; onDeleted: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setDeleting(true);
    setError(null);
    try {
      await api(`/orders/${draft.id}`, { method: "DELETE" });
      setConfirm(false);
      onDeleted();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "We couldn’t delete the draft. Please try again.");
    } finally {
      setDeleting(false);
    }
  }

  const meta = [orderTitle(draft) === "Untitled order" ? draft.reference : orderTitle(draft), draft.customer.name].join(" · ");

  return (
    <section className={`${t.card} ${s.draft} ${first ? s.draftFirst : ""}`} aria-labelledby={`draft-${draft.id}`}>
      <div className={s.draftTop}>
        <Badge>Draft order</Badge>
        <span className={s.caption}>Last edited {timeAgo(draft.updated_at)}</span>
      </div>
      <div className={s.draftText}>
        <h2 id={`draft-${draft.id}`} className={s.heading}>
          {first ? "Continue your first order" : "Continue your draft order"}
        </h2>
        <p className={s.lead}>{meta}</p>
      </div>
      <div className={s.progress}>
        <p className={s.progressLabel}>
          {draft.steps_done} of {draft.steps_total} steps{draft.next_step && ` · Next: ${draft.next_step}`}
        </p>
        <div
          className={s.bars}
          role="progressbar"
          aria-label="Order setup progress"
          aria-valuemin={0}
          aria-valuemax={draft.steps_total}
          aria-valuenow={draft.steps_done}
          aria-valuetext={`${draft.steps_done} of ${draft.steps_total} steps done`}
        >
          {Array.from({ length: draft.steps_total }, (_, i) => (
            <span key={i} className={i < draft.steps_done ? s.barDone : s.bar} />
          ))}
        </div>
      </div>
      <div className={s.actions}>
        <ButtonLink href={resumeHref(draft)}>Resume draft</ButtonLink>
        <Button type="button" variant="ghost" onClick={() => setConfirm(true)}>
          Delete draft
        </Button>
      </div>

      <Modal
        open={confirm}
        onClose={() => !deleting && setConfirm(false)}
        icon="/icons/trash-danger.svg"
        tone="danger"
        title="Delete this draft order?"
        actions={
          <>
            <Button type="button" variant="destructive" onClick={remove} loading={deleting} loadingLabel="Deleting…">
              Delete draft
            </Button>
            <Button type="button" variant="secondary" onClick={() => setConfirm(false)} disabled={deleting}>
              Keep draft
            </Button>
          </>
        }
      >
        <p>The order details, measurements and uploaded references in this draft will be removed. The customer record is kept. This can’t be undone.</p>
        {error && (
          <p role="alert" className={s.error}>
            {error}
          </p>
        )}
      </Modal>
    </section>
  );
}
