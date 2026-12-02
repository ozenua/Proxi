"use client";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { ButtonLink } from "@/components/ui/Button";
import { ADJUSTMENT_STATUS, shortDate, type Adjustment } from "@/lib/portal";
import { PortalHeader } from "../PortalShell";
import { Empty, LoadError, Loading, useLoad } from "../parts";
import s from "../portal.module.css";

/** Adjustments (FE-08): fit or finish changes after a fitting or delivery. */
export default function Adjustments() {
  const { data, error, reload } = useLoad<{ adjustments: Adjustment[] }>("/customer-portal/adjustments");
  if (error) return <LoadError message={error} retry={reload} />;
  if (!data) return <Loading />;

  return (
    <>
      <PortalHeader title="Adjustments" lead="Ask for a change to the fit or finish of a garment." action={<ButtonLink href="/portal/adjustments/new">New request</ButtonLink>} />
      {data.adjustments.length === 0 ? (
        <Empty title="No requests yet">After a fitting, tell your designer what should be taken in, let out or changed.</Empty>
      ) : (
        <section className={s.card}>
          <ul className={s.list}>
            {data.adjustments.map((a) => {
              const st = ADJUSTMENT_STATUS[a.status] ?? ADJUSTMENT_STATUS.submitted;
              return (
                <li key={a.id}>
                  <Link href={`/portal/adjustments/${a.id}`} className={s.listItem}>
                    <span className={s.listBody}>
                      <span className={s.listTitle}>{a.title}</span>
                      <span className={s.small}>
                        {a.garment ? `${a.garment.name} · ` : ""}Sent {shortDate(a.created_at)}
                      </span>
                    </span>
                    <Badge tone={st.tone}>{st.label}</Badge>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
