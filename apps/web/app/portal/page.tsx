"use client";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { ButtonLink } from "@/components/ui/Button";
import { DESIGN_STATUS, ORDER_STATUS, dateTime, shortDate } from "@/lib/portal";
import { usePortal } from "./PortalProvider";
import { PortalHeader } from "./PortalShell";
import { ProgressBar } from "./parts";
import s from "./portal.module.css";

/** Overview (FE-03): what needs the customer, where the order is, what's next. */
export default function PortalOverview() {
  const { overview } = usePortal();
  const { business, customer, order, progress, pending_actions, upcoming_fittings, recent_activity, featured, sections, welcome } = overview;
  const status = ORDER_STATUS[order.status];

  return (
    <>
      <PortalHeader title={`Hello, ${customer.first_name}.`} lead={welcome ?? status.blurb(business.name)} />
      <div className={s.grid}>
        <div className={s.col}>
          {pending_actions.length > 0 && (
            <section className={s.card} aria-labelledby="attention">
              <h2 id="attention" className={s.cardTitle}>
                Needs your attention
              </h2>
              <ul className={s.list}>
                {pending_actions.map((a) => (
                  <li key={`${a.type}-${a.href}`}>
                    <Link href={a.href} className={s.listItem}>
                      <span className={s.listBody}>
                        <span className={s.listTitle}>{a.title}</span>
                        <span className={s.small}>{a.detail}</span>
                      </span>
                      <span aria-hidden="true">→</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {featured && (
            <section className={s.card} aria-labelledby="featured">
              <div className={s.spread}>
                <div>
                  <p className={s.eyebrow}>
                    Garment {featured.position} of {order.garment_count}
                  </p>
                  <h2 id="featured" className={s.display}>
                    {featured.garment.name}
                  </h2>
                </div>
                {featured.design && <Badge tone={DESIGN_STATUS[featured.design.status].tone}>{DESIGN_STATUS[featured.design.status].label}</Badge>}
              </div>
              {featured.images.length > 0 && (
                <div className={s.photo} style={{ aspectRatio: "16 / 10" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={featured.images[0]} alt={`Design for ${featured.garment.name}`} />
                </div>
              )}
              {featured.garment.description && <p className={s.muted}>{featured.garment.description}</p>}
              <div className={s.row}>
                {featured.design ? (
                  <ButtonLink href={`/portal/designs/${featured.design.id}`}>{featured.design.status === "awaiting" ? "Review design" : "View design"}</ButtonLink>
                ) : (
                  <ButtonLink href="/portal/order" variant="secondary">
                    View order
                  </ButtonLink>
                )}
              </div>
            </section>
          )}

          <section className={s.card} aria-labelledby="activity">
            <h2 id="activity" className={s.cardTitle}>
              Recent activity
            </h2>
            {recent_activity.length ? (
              <ul className={s.list}>
                {recent_activity.map((a, i) => (
                  <li key={i} className={s.listItem}>
                    <span className={s.listBody}>
                      <span className={s.muted} style={{ color: "var(--color-ink)" }}>
                        {a.label}
                      </span>
                      <span className={s.small}>{dateTime(a.at)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={s.muted}>Updates from {business.name} will show here.</p>
            )}
          </section>
        </div>

        <div className={s.col}>
          <section className={s.card} aria-labelledby="status">
            <p id="status" className={s.eyebrow}>
              Current status
            </p>
            <div>
              <Badge tone={status.tone}>{status.label}</Badge>
            </div>
            <dl className={s.dl}>
              <dt>Order</dt>
              <dd>{order.reference}</dd>
              {order.occasion && (
                <>
                  <dt>Occasion</dt>
                  <dd>{order.occasion}</dd>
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

          {sections.production && (
            <section className={s.card} aria-labelledby="progress">
              <div className={s.spread}>
                <h2 id="progress" className={s.cardTitle}>
                  Production progress
                </h2>
                {progress && <span className={s.small}>{progress.percent}%</span>}
              </div>
              {progress ? (
                <>
                  <ProgressBar percent={progress.percent} label="Production progress" />
                  <p className={s.small}>
                    {progress.completed} of {progress.total} stages complete{progress.current ? ` · Now: ${progress.current.name}` : ""}
                  </p>
                  <Link href="/portal/production" className={s.textLink}>
                    See all stages →
                  </Link>
                </>
              ) : (
                <p className={s.muted}>Production hasn’t started yet.</p>
              )}
            </section>
          )}

          {sections.fittings && (
            <section className={s.card} aria-labelledby="fittings">
              <h2 id="fittings" className={s.cardTitle}>
                Upcoming fittings
              </h2>
              {upcoming_fittings.length ? (
                <ul className={s.list}>
                  {upcoming_fittings.map((f) => (
                    <li key={f.id} className={s.listItem}>
                      <span className={s.listBody}>
                        <span className={s.listTitle}>{f.title}</span>
                        <span className={s.small}>
                          {dateTime(f.starts_at)}
                          {f.location ? ` · ${f.location}` : ""}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={s.muted}>No fittings scheduled.</p>
              )}
            </section>
          )}
        </div>
      </div>
    </>
  );
}
