"use client";
import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Drawer";
import { Select } from "@/components/ui/Select";
import { TextArea } from "@/components/ui/TextArea";
import { TextField } from "@/components/ui/TextField";
import { api } from "@/lib/api";
import { formatDate, STAGE_STATUS } from "@/lib/order-flow";
import type { Progress, StageRow } from "@/lib/workspace";
import { Card, Checkbox, DateInput, Empty, FieldError, LoadError, PrivateTag, ProgressBar, Skeleton, useAction, useLoad } from "../../../ws";
import s from "../../../workspace.module.css";
import { useOrder } from "../OrderWorkspace";

type ProductionData = { progress: Progress; customer_progress: Progress; stages: StageRow[] };

/** Production (PRD §7, WS-ORD-06): configurable stages; ordering and progress come from the server. */
export function Production() {
  const { order, refresh, readOnly } = useOrder();
  const { data, setData, error, reload } = useLoad<ProductionData>(`/orders/${order.id}/production-stages`);
  const action = useAction(() => void refresh());
  const [editing, setEditing] = useState<StageRow | "new" | null>(null);

  if (error) return <LoadError message={error.message} retry={reload} />;
  if (!data) return <Skeleton rows={5} label="Loading production" />;
  const { stages, progress, customer_progress } = data;

  async function move(index: number, by: -1 | 1) {
    const ids = stages.map((x) => x.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(index + by, 0, moved!);
    const out = await action.run(() => api<ProductionData>(`/orders/${order.id}/production-stages/order`, { method: "PUT", body: { ids } }));
    if (out) setData(out);
  }

  return (
    <div className={s.grid}>
      <Card
        title="Production stages"
        id="stages"
        action={
          !readOnly && (
            <Button size="sm" onClick={() => setEditing("new")}>
              Add stage
            </Button>
          )
        }
      >
        {action.error && <Alert title="That didn’t go through">{action.error}</Alert>}
        {stages.length ? (
          <ol className={s.timeline}>
            {stages.map((st, i) => {
              const ui = STAGE_STATUS[st.status];
              return (
                <li key={st.id} className={s.stage}>
                  <span className={`${s.stageIndex} ${st.status === "completed" ? s.stageDone : ""}`} aria-hidden="true">
                    {st.status === "completed" ? "✓" : i + 1}
                  </span>
                  <span className={s.stageBody}>
                    <span className={s.row}>
                      <span className={s.listTitle}>{st.name}</span>
                      <Badge tone={ui.tone}>{ui.label}</Badge>
                      {st.overdue && <Badge tone="error">Overdue</Badge>}
                      {!st.visible && <PrivateTag>Hidden from customer</PrivateTag>}
                    </span>
                    {st.description && <span className={s.small}>{st.description}</span>}
                    <span className={s.small}>
                      {st.completed_at ? `Completed ${formatDate(st.completed_at)}` : st.expected_date ? `Expected ${formatDate(st.expected_date)}` : "No date set"}
                      {st.hold_reason ? ` · ${st.status === "skipped" ? "Skipped" : "On hold"}: ${st.hold_reason}` : ""}
                    </span>
                    {st.customer_update && <span className={`${s.note} ${s.noteCustomer}`}>{st.customer_update}</span>}
                    {st.note && (
                      <span className={s.row}>
                        <PrivateTag>Internal note</PrivateTag>
                        <span className={s.small}>{st.note}</span>
                      </span>
                    )}
                  </span>
                  {!readOnly && (
                    <span className={s.stageControls}>
                      <button type="button" className={s.iconBtn} aria-label={`Move ${st.name} up`} disabled={i === 0 || action.busy} onClick={() => void move(i, -1)}>
                        ↑
                      </button>
                      <button type="button" className={s.iconBtn} aria-label={`Move ${st.name} down`} disabled={i === stages.length - 1 || action.busy} onClick={() => void move(i, 1)}>
                        ↓
                      </button>
                      <Button size="sm" variant="secondary" onClick={() => setEditing(st)}>
                        Update
                      </Button>
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        ) : (
          <Empty title="No production stages yet" action={!readOnly && <Button size="sm" onClick={() => setEditing("new")}>Add the first stage</Button>}>
            Set up the steps this order goes through, like cutting, sewing and fitting.
          </Empty>
        )}
      </Card>

      <div className={s.stack}>
        <Card title="Progress" id="progress">
          {progress ? (
            <div className={s.stackTight}>
              <div className={s.rowBetween}>
                <span className={s.listTitle}>{progress.current ? progress.current.name : "All stages done"}</span>
                <span className={s.small}>{progress.percent}%</span>
              </div>
              <ProgressBar percent={progress.percent} label="Production progress" />
              <p className={s.small}>
                {progress.completed} of {progress.total} stages complete (skipped stages don’t count).
              </p>
            </div>
          ) : (
            <p className={s.muted}>Add stages to track progress.</p>
          )}
          <p className={s.small}>
            The customer sees {customer_progress ? `${customer_progress.percent}% (${customer_progress.total} visible stage${customer_progress.total === 1 ? "" : "s"})` : "no stages"}. Hidden stages and internal notes never reach them.
          </p>
        </Card>
      </div>

      <StageForm
        stage={editing}
        onClose={() => setEditing(null)}
        onSaved={(out) => {
          setData(out);
          setEditing(null);
          void refresh();
        }}
      />
    </div>
  );
}

const STATUSES = Object.entries(STAGE_STATUS).map(([value, v]) => ({ value, label: v.label }));

function StageForm({ stage, onClose, onSaved }: { stage: StageRow | "new" | null; onClose: () => void; onSaved: (d: ProductionData) => void }) {
  const { order } = useOrder();
  const action = useAction();
  const isNew = stage === "new";
  const empty = { name: "", description: "", status: "not_started", expected_date: "", completed_at: "", visible: true, note: "", customer_update: "", hold_reason: "" };
  const [f, setF] = useState(empty);
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    if (!stage) return;
    setConfirmRemove(false);
    action.reset();
    setF(
      stage === "new"
        ? empty
        : {
            name: stage.name,
            description: stage.description ?? "",
            status: stage.status,
            expected_date: stage.expected_date ?? "",
            completed_at: stage.completed_at ?? "",
            visible: stage.visible,
            note: stage.note ?? "",
            customer_update: stage.customer_update ?? "",
            hold_reason: stage.hold_reason ?? "",
          },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  const removable = stage && stage !== "new" && stage.status === "not_started" && !stage.customer_update;

  async function save() {
    const body = {
      name: f.name,
      description: f.description || null,
      status: f.status,
      expected_date: f.expected_date || null,
      completed_at: f.status === "completed" ? f.completed_at || null : null,
      visible: f.visible,
      note: f.note || null,
      customer_update: f.customer_update || null,
      hold_reason: f.status === "on_hold" || f.status === "skipped" ? f.hold_reason || null : null,
    };
    const out = await action.run(() =>
      isNew ? api<ProductionData>(`/orders/${order.id}/production-stages`, { body }) : api<ProductionData>(`/orders/${order.id}/production-stages/${(stage as StageRow).id}`, { method: "PATCH", body }),
    );
    if (out) onSaved(out);
  }

  async function remove() {
    const out = await action.run(() => api<ProductionData>(`/orders/${order.id}/production-stages/${(stage as StageRow).id}`, { method: "DELETE" }));
    if (out) onSaved(out);
  }

  return (
    <Drawer open={stage !== null} onClose={onClose} title={isNew ? "Add stage" : "Update stage"}>
      <form
        className={s.form}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {action.error && <Alert title="Not saved">{action.error}</Alert>}
        <div>
          <TextField label="Stage name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} required invalid={Boolean(action.fields.name)} />
          <FieldError message={action.fields.name} />
        </div>
        <TextArea label="Description (optional)" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} rows={2} maxLength={500} />
        <Select label="Status" value={f.status} options={STATUSES} onChange={(v) => setF({ ...f, status: v })} />
        {(f.status === "on_hold" || f.status === "skipped") && <TextField label={f.status === "on_hold" ? "Why is it on hold? (private)" : "Why skip it? (private)"} value={f.hold_reason} onChange={(e) => setF({ ...f, hold_reason: e.target.value })} maxLength={300} />}
        <DateInput label="Expected date" value={f.expected_date} onChange={(v) => setF({ ...f, expected_date: v })} error={action.fields.expected_date} />
        {f.status === "completed" && <DateInput label="Completed on (defaults to today)" value={f.completed_at} onChange={(v) => setF({ ...f, completed_at: v })} />}
        <Checkbox label="Show this stage to the customer" checked={f.visible} onChange={(v) => setF({ ...f, visible: v })} hint="Hidden stages never appear in the portal or its progress." />
        <div className={s.stackTight}>
          <span className={s.visTag} style={{ alignSelf: "flex-start" }}>
            Customer can see
          </span>
          <TextArea label="Progress update for the customer" value={f.customer_update} onChange={(e) => setF({ ...f, customer_update: e.target.value })} rows={3} maxLength={1000} />
          {!f.visible && f.customer_update && <p className={s.small}>This stage is hidden, so the customer won’t see this update.</p>}
        </div>
        <div className={s.stackTight}>
          <PrivateTag>Internal only</PrivateTag>
          <TextArea label="Internal note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} rows={2} maxLength={1000} />
        </div>
        <div className={s.formActions}>
          <Button type="submit" loading={action.busy && !confirmRemove} loadingLabel="Saving…" disabled={!f.name.trim()}>
            {isNew ? "Add stage" : "Save"}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
        {stage && stage !== "new" && (
          <div className={s.stackTight} style={{ borderTop: "1px solid var(--color-border)", paddingTop: 14 }}>
            {removable ? (
              confirmRemove ? (
                <div className={s.row}>
                  <span className={s.small}>Remove “{stage.name}”?</span>
                  <Button type="button" size="sm" variant="destructive" loading={action.busy} onClick={() => void remove()}>
                    Remove stage
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmRemove(false)}>
                    Keep it
                  </Button>
                </div>
              ) : (
                <div>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmRemove(true)}>
                    Remove stage
                  </Button>
                </div>
              )
            ) : (
              <p className={s.small}>Stages with progress can’t be removed. Mark it skipped instead so the history stays.</p>
            )}
          </div>
        )}
      </form>
    </Drawer>
  );
}
