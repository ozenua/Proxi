import type { ReactNode } from "react";
import s from "./orders.module.css";

/** Placeholder for dashboard sections that aren't designed or built yet. */
export function ComingSoon({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div>
      <div className={s.pageHeader}>
        <h1 className={s.pageTitle}>{title}</h1>
      </div>
      <div className={`${s.card} ${s.empty}`}>
        <p className={s.emptyTitle}>Coming soon</p>
        <p className={s.emptyBody}>{children}</p>
        {action}
      </div>
    </div>
  );
}
