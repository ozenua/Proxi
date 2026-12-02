"use client";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { DESIGN_STATUS, shortDate, type DesignSummary } from "@/lib/portal";
import { PortalHeader } from "../PortalShell";
import { Empty, LoadError, Loading, useLoad } from "../parts";
import s from "../portal.module.css";

/** Designs (FE-05): everything the designer shared, awaiting review first. */
export default function Designs() {
  const { data, error, reload } = useLoad<{ designs: DesignSummary[] }>("/customer-portal/designs");
  if (error) return <LoadError message={error} retry={reload} />;
  if (!data) return <Loading />;
  const designs = [...data.designs].sort((a, b) => Number(b.status === "awaiting") - Number(a.status === "awaiting"));
  const waiting = designs.filter((d) => d.status === "awaiting").length;

  return (
    <>
      <PortalHeader title="Designs" lead={waiting ? `${waiting} design${waiting === 1 ? " is" : "s are"} waiting for your review.` : "Sketches and photos your designer has shared with you."} />
      {designs.length === 0 ? (
        <Empty title="Nothing shared yet">Your designer will share sketches here when they’re ready.</Empty>
      ) : (
        <ul className={s.designGrid} style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {designs.map((d) => (
            <li key={d.id}>
              <Link href={`/portal/designs/${d.id}`} className={s.designCard}>
                <span className={s.photo}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={d.url} alt="" />
                </span>
                <span className={s.listBody} style={{ padding: "0 6px 6px" }}>
                  <span className={s.spread}>
                    <span className={s.listTitle}>{d.title}</span>
                    <Badge tone={DESIGN_STATUS[d.status].tone}>{DESIGN_STATUS[d.status].label}</Badge>
                  </span>
                  <span className={s.small}>
                    {d.garment ? `${d.garment} · ` : ""}Version {d.version} · {shortDate(d.uploaded_at)}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
