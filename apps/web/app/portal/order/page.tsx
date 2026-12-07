"use client";
import { Badge } from "@/components/ui/Badge";
import { GARMENT_STATUS, ORDER_STATUS, humanize, shortDate, type OrderDetail } from "@/lib/portal";
import { PortalHeader } from "../PortalShell";
import { LoadError, Loading, useLoad } from "../parts";
import s from "../portal.module.css";
import { CommentThread } from "../CommentThread";

/** My order (FE-04): garments, key dates and — only if shared — measurements. */
export default function MyOrder() {
  const { data, error, reload } = useLoad<OrderDetail>("/customer-portal/order");
  if (error) return <LoadError message={error} retry={reload} />;
  if (!data) return <Loading />;
  const { order, garments, measurements } = data;
  const status = ORDER_STATUS[order.status];

  return (
    <>
      <PortalHeader title="My order" lead={order.title ?? `Order ${order.reference}`} />
      <div className={s.grid}>
        <div className={s.col}>
          {garments.map((g, i) => (
            <section key={g.id} className={s.card} aria-labelledby={`g-${g.id}`}>
              <div className={s.spread}>
                <div>
                  <p className={s.eyebrow}>
                    Garment {i + 1} of {garments.length}
                  </p>
                  <h2 id={`g-${g.id}`} className={s.display}>
                    {g.name}
                  </h2>
                </div>
                <Badge tone={GARMENT_STATUS[g.status].tone}>{GARMENT_STATUS[g.status].label}</Badge>
              </div>
              {g.images.length > 0 && (
                <ul className={s.files}>
                  {g.images.map((src) => (
                    <li key={src} className={s.thumb} style={{ width: 96, height: 120 }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={src} alt={`Design for ${g.name}`} />
                    </li>
                  ))}
                </ul>
              )}
              <dl className={s.dl}>
                <dt>Type</dt>
                <dd>{humanize(g.type)}</dd>
                <dt>Quantity</dt>
                <dd>{g.quantity}</dd>
                {g.description && (
                  <>
                    <dt>Notes</dt>
                    <dd>{g.description}</dd>
                  </>
                )}
              </dl>
              <details className={s.disclosure}>
                <summary>Comments on {g.name}</summary>
                <CommentThread contextType="garment" contextId={g.id} subject={g.name} />
              </details>
            </section>
          ))}
          <section className={s.card} aria-labelledby="order-comments">
            <h2 id="order-comments" className={s.cardTitle}>
              Comments on your order
            </h2>
            <CommentThread contextType="order" subject="your order" />
          </section>
        </div>
        <div className={s.col}>
          <section className={s.card} aria-labelledby="details">
            <h2 id="details" className={s.cardTitle}>
              Order details
            </h2>
            <div>
              <Badge tone={status.tone}>{status.label}</Badge>
            </div>
            <dl className={s.dl}>
              <dt>Reference</dt>
              <dd>{order.reference}</dd>
              {order.occasion && (
                <>
                  <dt>Occasion</dt>
                  <dd>{order.occasion}</dd>
                </>
              )}
              {order.order_date && (
                <>
                  <dt>Ordered</dt>
                  <dd>{shortDate(order.order_date)}</dd>
                </>
              )}
              {order.expected_completion && (
                <>
                  <dt>Expected</dt>
                  <dd>{shortDate(order.expected_completion)}</dd>
                </>
              )}
            </dl>
          </section>
          {measurements && (
            <section className={s.card} aria-labelledby="measurements">
              <div className={s.spread}>
                <h2 id="measurements" className={s.cardTitle}>
                  Your measurements
                </h2>
                <span className={s.small}>Version {measurements.version}</span>
              </div>
              <dl className={s.dl}>
                {Object.entries(measurements.values).map(([k, v]) => (
                  <div key={k} style={{ display: "contents" }}>
                    <dt>{humanize(k)}</dt>
                    <dd className={s.money}>
                      {v} {measurements.unit}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className={s.small}>Something look wrong? Send your designer a message.</p>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
