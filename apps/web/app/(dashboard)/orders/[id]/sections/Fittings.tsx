"use client";
import { useEffect, useRef, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Drawer";
import { Select } from "@/components/ui/Select";
import { TextArea } from "@/components/ui/TextArea";
import { TextField } from "@/components/ui/TextField";
import { api } from "@/lib/api";
import { dateTime, toLocalInput, type Fitting, type GarmentRow } from "@/lib/workspace";
import { Card, Checkbox, DateInput, Empty, FieldError, LoadError, PrivateTag, Skeleton, useAction, useLoad } from "../../../ws";
import s from "../../../workspace.module.css";
import { useOrder } from "../OrderWorkspace";
import { CommentThread } from "../../../CommentThread";

const STATUS: Record<Fitting["status"], { label: string; tone: BadgeTone }> = {
  scheduled: { label: "Scheduled", tone: "info" },
  completed: { label: "Completed", tone: "success" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

/** Fittings (PRD §10, WS-ORD-09): the customer sees shared details read-only; internal notes stay here. */
export function Fittings() {
  const { order, item, refresh, readOnly } = useOrder();
  const { data, setData, error, reload } = useLoad<{ fittings: Fitting[] }>(`/orders/${order.id}/fittings`);
  const garments = useLoad<{ garments: GarmentRow[] }>(`/orders/${order.id}/garments`);
  const [editing, setEditing] = useState<Fitting | "new" | null>(null);
  const opened = useRef<string | null>(null);

  // Deep link (?item=) opens that fitting once.
  useEffect(() => {
    if (item && data && opened.current !== item) {
      const f = data.fittings.find((x) => x.id === item);
      if (f) setEditing(f);
      opened.current = item;
    }
  }, [item, data]);

  if (error) return <LoadError message={error.message} retry={reload} />;
  if (!data) return <Skeleton rows={3} label="Loading fittings" />;
  const now = Date.now();
  const upcoming = data.fittings.filter((f) => f.status === "scheduled" && new Date(f.starts_at).getTime() >= now);
  const past = data.fittings.filter((f) => !upcoming.includes(f));

  return (
    <div className={s.stack}>
      <Card title="Fittings" id="fittings" action={!readOnly && <Button size="sm" onClick={() => setEditing("new")}>Schedule fitting</Button>}>
        {data.fittings.length === 0 ? (
          <Empty title="No fittings scheduled" action={!readOnly && <Button size="sm" onClick={() => setEditing("new")}>Schedule a fitting</Button>}>
            The customer sees the date, place and instructions in their portal. They can’t change them.
          </Empty>
        ) : (
          <>
            {[{ label: "Upcoming", rows: upcoming }, { label: "Past & other", rows: past }].map(
              (group) =>
                group.rows.length > 0 && (
                  <div key={group.label} className={s.stackTight}>
                    <p className={s.eyebrow}>{group.label}</p>
                    <ul className={s.list}>
                      {group.rows.map((f) => (
                        <li key={f.id} className={s.listItem}>
                          <button type="button" className={s.rowLink} onClick={() => setEditing(f)} disabled={readOnly}>
                            <span className={s.listBody}>
                              <span className={s.listTitle}>{f.title}</span>
                              <span className={s.small}>
                                {dateTime(f.starts_at)}
                                {f.location ? ` · ${f.location}` : ""}
                              </span>
                              <span className={s.small}>{f.garments.length ? f.garments.map((g) => g.name).join(", ") : "All garments"}</span>
                            </span>
                            <span className={s.row}>
                              {f.status === "scheduled" && new Date(f.starts_at).getTime() < now && <Badge tone="warning">Needs update</Badge>}
                              <Badge tone={STATUS[f.status].tone}>{STATUS[f.status].label}</Badge>
                              {!f.visible && <PrivateTag>Hidden</PrivateTag>}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ),
            )}
          </>
        )}
      </Card>
      <FittingForm
        fitting={editing}
        garments={garments.data?.garments.filter((g) => !g.archived_at) ?? []}
        onClose={() => setEditing(null)}
        onSaved={(f) => {
          setData({ fittings: [...data.fittings.filter((x) => x.id !== f.id), f].sort((a, b) => a.starts_at.localeCompare(b.starts_at)) });
          setEditing(null);
          void refresh();
        }}
      />
    </div>
  );
}

function FittingForm({ fitting, garments, onClose, onSaved }: { fitting: Fitting | "new" | null; garments: GarmentRow[]; onClose: () => void; onSaved: (f: Fitting) => void }) {
  const { order } = useOrder();
  const action = useAction();
  const isNew = fitting === "new";
  const [f, setF] = useState({ title: "", starts_at: "", location: "", instructions: "", internal_note: "", visible: true, status: "scheduled", garment_ids: [] as string[] });

  useEffect(() => {
    if (!fitting) return;
    action.reset();
    setF(
      fitting === "new"
        ? { title: "Fitting", starts_at: "", location: "", instructions: "", internal_note: "", visible: true, status: "scheduled", garment_ids: [] }
        : {
            title: fitting.title,
            starts_at: toLocalInput(fitting.starts_at),
            location: fitting.location ?? "",
            instructions: fitting.instructions ?? "",
            internal_note: fitting.internal_note ?? "",
            visible: fitting.visible,
            status: fitting.status,
            garment_ids: fitting.garments.map((g) => g.id),
          },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitting]);

  async function save() {
    const body = {
      title: f.title,
      starts_at: f.starts_at ? new Date(f.starts_at).toISOString() : "",
      location: f.location || null,
      instructions: f.instructions || null,
      internal_note: f.internal_note || null,
      visible: f.visible,
      status: f.status,
      garment_ids: f.garment_ids,
    };
    const out = await action.run(() =>
      isNew ? api<{ fitting: Fitting }>(`/orders/${order.id}/fittings`, { body }) : api<{ fitting: Fitting }>(`/orders/${order.id}/fittings/${(fitting as Fitting).id}`, { method: "PATCH", body }),
    );
    if (out) onSaved(out.fitting);
  }

  const toggle = (id: string) => setF((x) => ({ ...x, garment_ids: x.garment_ids.includes(id) ? x.garment_ids.filter((g) => g !== id) : [...x.garment_ids, id] }));

  return (
    <Drawer open={fitting !== null} onClose={onClose} title={isNew ? "Schedule fitting" : "Fitting"}>
      <form
        className={s.form}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {action.error && <Alert title="Not saved">{action.error}</Alert>}
        <div>
          <TextField label="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={80} required />
          <FieldError message={action.fields.title} />
        </div>
        <DateInput label="Date and time" type="datetime-local" value={f.starts_at} onChange={(v) => setF({ ...f, starts_at: v })} error={action.fields.starts_at} required />
        <p className={s.small}>Shown in your local time zone; stored as UTC.</p>
        {!isNew && (
          <Select
            label="Status"
            value={f.status}
            options={Object.entries(STATUS).map(([value, v]) => ({ value, label: v.label }))}
            onChange={(v) => setF({ ...f, status: v })}
          />
        )}
        <TextField label="Location" value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} maxLength={300} />
        <div className={s.stackTight}>
          <span className={s.visTag} style={{ alignSelf: "flex-start" }}>
            Customer can see
          </span>
          <TextArea label="Instructions for the customer" value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} rows={3} maxLength={1000} />
        </div>
        <div className={s.stackTight}>
          <PrivateTag>Internal only</PrivateTag>
          <TextArea label="Internal note" value={f.internal_note} onChange={(e) => setF({ ...f, internal_note: e.target.value })} rows={2} maxLength={1000} />
        </div>
        {garments.length > 0 && (
          <fieldset style={{ border: 0, margin: 0, padding: 0 }} className={s.stackTight}>
            <legend className={s.fieldLabel} style={{ marginBottom: 8 }}>
              Garments being fitted
            </legend>
            {garments.map((g) => (
              <Checkbox key={g.id} label={g.name} checked={f.garment_ids.includes(g.id)} onChange={() => toggle(g.id)} />
            ))}
          </fieldset>
        )}
        <Checkbox label="Show this fitting to the customer" checked={f.visible} onChange={(v) => setF({ ...f, visible: v })} hint="They get an email when a visible fitting is created or its details change." />
        <div className={s.formActions}>
          <Button type="submit" loading={action.busy} loadingLabel="Saving…" disabled={!f.title.trim() || !f.starts_at}>
            {isNew ? "Schedule" : "Save changes"}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
      {!isNew && fitting && (
        <div className={s.stackTight} style={{ borderTop: "1px solid var(--color-border)", paddingTop: 16 }}>
          <p className={s.cardTitle}>Comments</p>
          <CommentThread orderId={order.id} contextType="fitting" contextId={(fitting as Fitting).id} subject="this fitting" />
        </div>
      )}
    </Drawer>
  );
}
