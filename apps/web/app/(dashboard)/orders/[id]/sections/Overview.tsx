"use client";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { formatDate, formatMoney, PAYMENT_STATUS } from "@/lib/order-flow";
import { timeAgo } from "@/lib/orders";
import { ACCESS_STATE, dateTime, sectionHref, type OrderOverview } from "@/lib/workspace";
import { Card, Empty, LoadError, ProgressBar, Skeleton, useLoad } from "../../../ws";
import s from "../../../workspace.module.css";
import { useOrder } from "../OrderWorkspace";
import { ActivityList } from "./Activity";
import { CommentThread } from "../../../CommentThread";

/** Order overview (PRD §4, WS-ORD-03): what needs attention, then the summary. */
export function OrderOverviewSection({ onOpenAccess }: { onOpenAccess: () => void }) {
  const { order, readOnly } = useOrder();
  const { data, error, reload } = useLoad<OrderOverview>(`/orders/${order.id}/overview`);
  if (error) return <LoadError message={error.message} retry={reload} />;
  if (!data) return <Skeleton rows={4} label="Loading overview" />;
  const { summary, garments, production, collaboration, pending_actions, recent_activity } = data;
  const money = (v: number | null) => formatMoney(v, summary.currency);
  const access = ACCESS_STATE[order.access];

  return (
    <div className={s.grid}>
      <div className={s.stack}>
        <Card title="Needs your attention" id="attention">
          {pending_actions.length ? (
            <ul className={s.list}>
              {pending_actions.map((p, i) => (
                <li key={`${p.type}-${p.item ?? i}`} className={s.listItem}>
                  <Link href={sectionHref(order.id, p.section, p.item)} className={`${s.rowLink} ${s.pending} ${p.priority === 1 ? s.priority1 : ""}`}>
                    <span className={s.listBody}>
                      <span className={s.listTitle}>{p.title}</span>
                      <span className={s.small}>{p.detail}</span>
                    </span>
                    <span className={s.small}>{timeAgo(p.at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className={s.muted}>You’re all caught up on this order.</p>
          )}
        </Card>

        <Card
          title={`Garments (${garments.length})`}
          id="garments"
          action={
            <Link href={sectionHref(order.id, "garments")} className={s.link}>
              View all
            </Link>
          }
        >
          {garments.length ? (
            <div className={s.cards}>
              {garments.map((g) => (
                <Link key={g.id} href={sectionHref(order.id, "garments", g.id)} className={s.tile}>
                  <span className={s.thumb}>
                    {g.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={g.image} alt="" />
                    ) : (
                      "No image yet"
                    )}
                  </span>
                  <span className={s.listBody}>
                    <span className={s.listTitle}>{g.name}</span>
                    <span className={s.small}>
                      {g.type} · ×{g.quantity}
                    </span>
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            <Empty title="No garments yet" action={!readOnly && <Link href={sectionHref(order.id, "garments")} className={s.link}>Add the first garment</Link>} />
          )}
        </Card>

        <Card title="Order comments" id="order-comments">
          <CommentThread orderId={order.id} contextType="order" readOnly={readOnly} subject="the order as a whole" />
        </Card>

        <Card title="Recent activity" id="recent" action={<Link href={`/activity?order=${order.id}`} className={s.link}>All activity</Link>}>
          {recent_activity.length ? <ActivityList events={recent_activity} orderId={order.id} /> : <p className={s.muted}>Nothing has happened on this order yet.</p>}
        </Card>
      </div>

      <div className={s.stack}>
        <Card title="Order summary" id="summary">
          <dl className={s.dl}>
            <dt>Customer</dt>
            <dd>
              <Link href={`/customers/${order.customer.id}`} className={s.link}>
                {order.customer.name}
              </Link>
              <br />
              <a href={`mailto:${order.customer.email}`} className={s.small}>
                {order.customer.email}
              </a>
            </dd>
            {summary.occasion && (
              <>
                <dt>Occasion</dt>
                <dd>{summary.occasion}</dd>
              </>
            )}
            <dt>Created</dt>
            <dd>{dateTime(summary.created_at)}</dd>
            <dt>Due</dt>
            <dd>{summary.expected_completion ? formatDate(summary.expected_completion) : <span className={s.small}>Not set</span>}</dd>
          </dl>
          {summary.description && <p className={s.body}>{summary.description}</p>}
        </Card>

        <Card title="Production" id="production" action={<Link href={sectionHref(order.id, "production")} className={s.link}>Open</Link>}>
          {!production.configured ? (
            <p className={s.muted}>No production stages yet. Set up this order’s workflow in Production.</p>
          ) : production.progress ? (
            <div className={s.stackTight}>
              <div className={s.rowBetween}>
                <span className={s.listTitle}>
                  {production.progress.current ? (
                    <Link href={sectionHref(order.id, "production")} className={s.link}>
                      {production.progress.current.name}
                    </Link>
                  ) : (
                    "All stages done"
                  )}
                </span>
                <span className={s.small}>
                  {production.progress.completed} of {production.progress.total} · {production.progress.percent}%
                </span>
              </div>
              <ProgressBar percent={production.progress.percent} label="Production progress" />
              <div className={s.row}>
                {production.on_hold && <Badge tone="warning">On hold</Badge>}
                {production.overdue.length > 0 && <Badge tone="error">{production.overdue.length} overdue</Badge>}
              </div>
              {production.upcoming.length > 0 && (
                <p className={s.small}>
                  Next: {production.upcoming.map((u) => `${u.name}${u.expected_date ? ` (${formatDate(u.expected_date)})` : ""}`).join(", ")}
                </p>
              )}
            </div>
          ) : (
            <p className={s.muted}>All stages are skipped.</p>
          )}
        </Card>

        <Card title="Payments" id="payments" action={<Link href={sectionHref(order.id, "payments")} className={s.link}>Open</Link>}>
          {summary.payments.total == null && summary.payments.paid === 0 ? (
            <p className={s.muted}>No price set and no payments recorded yet.</p>
          ) : (
            <dl className={s.dl}>
              <dt>Total</dt>
              <dd className={s.money}>{money(summary.payments.total)}</dd>
              <dt>Paid</dt>
              <dd className={s.money}>{money(summary.payments.paid)}</dd>
              {summary.payments.balance != null && (
                <>
                  <dt>Balance</dt>
                  <dd className={s.money}>{money(summary.payments.balance)}</dd>
                </>
              )}
              <dt>Status</dt>
              <dd>
                <Badge tone={PAYMENT_STATUS[summary.payments.status].tone}>{PAYMENT_STATUS[summary.payments.status].label}</Badge>
              </dd>
            </dl>
          )}
        </Card>

        <Card title="Customer collaboration" id="collab">
          <ul className={s.list}>
            <CollabRow href={sectionHref(order.id, "messages")} label="Messages" value={collaboration.unread_messages ? `${collaboration.unread_messages} new` : collaboration.latest_message ? `Last ${timeAgo(collaboration.latest_message.created_at)}` : "None yet"} attention={collaboration.unread_messages > 0} />
            <CollabRow href={sectionHref(order.id, "garments", null, "design")} label="Designs" value={collaboration.changes_requested ? `${collaboration.changes_requested} with changes requested` : collaboration.awaiting_approval ? `${collaboration.awaiting_approval} awaiting the customer` : collaboration.designs ? `${collaboration.designs} uploaded` : "None yet"} attention={collaboration.changes_requested > 0} />
            <CollabRow href={sectionHref(order.id, "production", null, "alterations")} label="Adjustments" value={collaboration.adjustments_pending ? `${collaboration.adjustments_pending} need a response` : "Nothing pending"} attention={collaboration.adjustments_pending > 0} />
            <CollabRow
              href={sectionHref(order.id, "production", null, "fittings")}
              label="Next fitting"
              value={collaboration.upcoming_fittings[0] ? dateTime(collaboration.upcoming_fittings[0].starts_at) : "None scheduled"}
            />
            <CollabRow href={sectionHref(order.id, "production", null, "fulfillment")} label="Collection & delivery" value={collaboration.open_issues ? `${collaboration.open_issues} problem reported` : "No issues"} attention={collaboration.open_issues > 0} />
          </ul>
          {!collaboration.latest_message && order.access === "not_invited" && <p className={s.small}>The customer can message you once you invite them to the order.</p>}
        </Card>

        <Card title="Customer portal" id="portal-access">
          <div className={s.row}>
            <Badge tone={access.tone}>{access.label}</Badge>
          </div>
          <p className={s.muted}>{access.blurb}</p>
          <div>
            <Button size="sm" variant="secondary" onClick={onOpenAccess}>
              Manage access
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}

function CollabRow({ href, label, value, attention }: { href: string; label: string; value: string; attention?: boolean }) {
  return (
    <li className={s.listItem}>
      <Link href={href} className={s.rowLink}>
        <span className={s.listTitle}>{label}</span>
        <span className={s.small} style={attention ? { color: "var(--color-danger-text)", fontWeight: 600 } : undefined}>
          {value}
        </span>
      </Link>
    </li>
  );
}
