"use client";
import { Badge } from "@/components/ui/Badge";
import { STAGE_STATUS, dateTime, shortDate, type Fitting, type Progress, type Stage } from "@/lib/portal";
import { PortalHeader } from "../PortalShell";
import { Empty, LoadError, Loading, ProgressBar, useLoad } from "../parts";
import s from "../portal.module.css";
import { CommentThread } from "../CommentThread";

/** Production (FE-06/FE-09): customer-visible stages, updates and fittings. */
export default function Production() {
  const { data, error, reload } = useLoad<{ progress: Progress; stages: Stage[]; fittings: Fitting[] }>("/customer-portal/production");
  if (error) return <LoadError message={error} retry={reload} />;
  if (!data) return <Loading />;
  const { progress, stages, fittings } = data;

  return (
    <>
      <PortalHeader title="Production" lead={progress ? `${progress.completed} of ${progress.total} stages complete.` : "Your designer hasn’t started production yet."} />
      <div className={s.grid}>
        <div className={s.col}>
          {stages.length === 0 ? (
            <Empty title="No stages yet">You’ll see each step here once production begins.</Empty>
          ) : (
            <section className={s.card} aria-labelledby="stages">
              <h2 id="stages" className={s.cardTitle}>
                Stages
              </h2>
              {progress && <ProgressBar percent={progress.percent} label="Production progress" />}
              <ol className={s.timeline}>
                {stages.map((st) => {
                  const ui = STAGE_STATUS[st.status] ?? STAGE_STATUS.not_started;
                  const dot = st.status === "completed" ? s.dotDone : st.status === "overdue" ? s.dotLate : st.status === "in_progress" || st.status === "on_hold" ? s.dotActive : "";
                  return (
                    <li key={st.id} className={s.step}>
                      <span className={`${s.dot} ${dot}`} aria-hidden="true">
                        {st.status === "completed" ? "✓" : ""}
                      </span>
                      <div className={s.stepBody}>
                        <div className={s.spread}>
                          <span className={s.listTitle}>{st.name}</span>
                          <Badge tone={ui.tone}>{ui.label}</Badge>
                        </div>
                        <span className={s.small}>{st.completed_at ? `Completed ${shortDate(st.completed_at)}` : st.expected_date ? `Expected ${shortDate(st.expected_date)}` : ""}</span>
                        {st.update && <p className={s.update}>{st.update}</p>}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          )}
        </div>
        <div className={s.col}>
          <section className={s.card} aria-labelledby="fittings">
            <h2 id="fittings" className={s.cardTitle}>
              Fittings
            </h2>
            {fittings.length ? (
              <ul className={s.list}>
                {fittings.map((f) => (
                  <li key={f.id} className={s.listItem} style={{ alignItems: "flex-start" }}>
                    <span className={s.listBody}>
                      <span className={s.listTitle}>{f.title}</span>
                      <span className={s.small}>{dateTime(f.starts_at)}</span>
                      {f.location && <span className={s.muted}>{f.location}</span>}
                      {f.instructions && <span className={s.update}>{f.instructions}</span>}
                      <details className={s.disclosure}>
                        <summary>Comments on this fitting</summary>
                        <CommentThread contextType="fitting" contextId={f.id} subject="this fitting" />
                      </details>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={s.muted}>No fittings scheduled yet.</p>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
