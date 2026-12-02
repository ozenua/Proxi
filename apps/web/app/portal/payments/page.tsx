"use client";
import { Badge } from "@/components/ui/Badge";
import { formatMoney } from "@/lib/order-flow";
import { PAYMENT_STATUS, humanize, shortDate, type Payments as PaymentsData } from "@/lib/portal";
import { PortalHeader } from "../PortalShell";
import { LoadError, Loading, useLoad } from "../parts";
import s from "../portal.module.css";

/** Payments (FE-10): totals, what's been received and what's left. Read-only. */
export default function Payments() {
  const { data, error, reload } = useLoad<PaymentsData>("/customer-portal/payments");
  if (error) return <LoadError message={error} retry={reload} />;
  if (!data) return <Loading />;
  const { currency, summary, breakdown, payments, deposit_due } = data;
  const money = (v: number | null) => (v == null ? "—" : formatMoney(v, currency));
  const st = PAYMENT_STATUS[summary.status];

  return (
    <>
      <PortalHeader title="Payments" lead="Payments are made directly to your designer. This page keeps track of them." action={<Badge tone={st.tone}>{st.label}</Badge>} />
      <div className={s.col}>
        <section className={`${s.card} ${s.stats}`} aria-label="Summary">
          <div>
            <p className={s.eyebrow}>Order total</p>
            <p className={s.big}>{money(summary.total)}</p>
          </div>
          <div>
            <p className={s.eyebrow}>Paid</p>
            <p className={s.big}>{money(summary.paid)}</p>
          </div>
          <div>
            <p className={s.eyebrow}>Balance</p>
            <p className={s.big}>{money(summary.balance)}</p>
          </div>
        </section>
        <div className={s.grid}>
          <section className={s.card} aria-labelledby="received">
            <h2 id="received" className={s.cardTitle}>
              Payments received
            </h2>
            {payments.length ? (
              <ul className={s.list}>
                {payments.map((p) => (
                  <li key={p.id} className={s.listItem}>
                    <span className={s.listBody}>
                      <span className={s.listTitle}>{p.kind === "deposit" ? "Deposit" : "Payment"}</span>
                      <span className={s.small}>{[shortDate(p.received_at), humanize(p.method), p.reference].filter(Boolean).join(" · ")}</span>
                    </span>
                    <span className={`${s.listTitle} ${s.money}`}>{money(p.amount)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={s.muted}>No payments recorded yet.</p>
            )}
          </section>
          <section className={s.card} aria-labelledby="breakdown">
            <h2 id="breakdown" className={s.cardTitle}>
              Breakdown
            </h2>
            {breakdown.length ? (
              <dl className={s.dl} style={{ gridTemplateColumns: "minmax(0, 1fr) auto" }}>
                {breakdown.map((b) => (
                  <div key={b.name} style={{ display: "contents" }}>
                    <dt>
                      {b.name}
                      {b.quantity > 1 ? ` × ${b.quantity}` : ""}
                    </dt>
                    <dd className={s.money}>{money(b.amount)}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className={s.muted}>Your designer hasn’t added prices yet.</p>
            )}
            {summary.deposit_required != null && (
              <p className={s.small}>
                Deposit: {money(summary.deposit_required)}
                {deposit_due ? ` · due ${shortDate(deposit_due)}` : ""}
              </p>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
