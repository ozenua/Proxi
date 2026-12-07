"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Combobox } from "@/components/ui/Combobox";
import { Stepper } from "@/components/ui/Controls";
import { Drawer } from "@/components/ui/Drawer";
import { Modal } from "@/components/ui/Modal";
import { Segmented } from "@/components/ui/Controls";
import { Select } from "@/components/ui/Select";
import { TextArea } from "@/components/ui/TextArea";
import { TextField } from "@/components/ui/TextField";
import { Toggle } from "@/components/ui/Toggle";
import { api } from "@/lib/api";
import { formatMoney, GARMENT_CATEGORIES, IN_TO_CM, MEASUREMENT_GROUPS, MEASUREMENT_LABELS, moneyInput, parseMoney, formatTyping } from "@/lib/order-flow";
import { ADJUSTMENT_STATUS, DESIGN_STATUS, dateTime, sectionHref, type AdjustmentStatus, type DesignSummary, type Fitting, type GarmentRow, type Measurements } from "@/lib/workspace";
import { Card, Empty, FieldError, LoadError, PrivateTag, Skeleton, useAction, useLoad } from "../../../ws";
import s from "../../../workspace.module.css";
import { useOrder } from "../OrderWorkspace";
import { CommentThread } from "../../../CommentThread";

type GarmentDetail = { garment: GarmentRow & { designs: DesignSummary[]; fittings: Fitting[]; adjustments: Array<{ id: string; title: string; status: AdjustmentStatus; created_at: string }> }; measurements: Measurements };

/** Garments (PRD §5, WS-ORD-04): list, detail, measurements and sharing. */
export function Garments() {
  const { order, item, go, refresh, readOnly } = useOrder();
  const list = useLoad<{ garments: GarmentRow[]; measurements: { recorded: boolean; shared: boolean } }>(item ? null : `/orders/${order.id}/garments`);
  const [adding, setAdding] = useState(false);

  if (item) return <GarmentDetailView id={item} />;
  if (list.error) return <LoadError message={list.error.message} retry={list.reload} />;
  if (!list.data) return <Skeleton rows={3} label="Loading garments" />;
  const { garments, measurements } = list.data;
  const active = garments.filter((g) => !g.archived_at);
  const archived = garments.filter((g) => g.archived_at);

  return (
    <div className={s.stack}>
      <Card
        title={`Garments (${active.length})`}
        id="garments"
        action={
          !readOnly && (
            <Button size="sm" onClick={() => setAdding(true)}>
              Add garment
            </Button>
          )
        }
      >
        <p className={s.small}>
          Measurements: {measurements.recorded ? "recorded" : "not recorded yet"} · {measurements.shared ? "shared read-only with the customer" : "private to you"}
        </p>
        {active.length ? (
          <div className={s.cards}>
            {active.map((g) => (
              <GarmentTile key={g.id} g={g} onOpen={() => go("garments", g.id)} />
            ))}
          </div>
        ) : (
          <Empty title="No garments yet" action={!readOnly && <Button size="sm" onClick={() => setAdding(true)}>Add the first garment</Button>} />
        )}
      </Card>
      {archived.length > 0 && (
        <Card title={`Archived (${archived.length})`} id="archived">
          <div className={s.cards}>
            {archived.map((g) => (
              <GarmentTile key={g.id} g={g} onOpen={() => go("garments", g.id)} />
            ))}
          </div>
        </Card>
      )}
      <GarmentForm
        open={adding}
        onClose={() => setAdding(false)}
        onSaved={(g) => {
          setAdding(false);
          void refresh();
          go("garments", g.id);
        }}
      />
    </div>
  );
}

function GarmentTile({ g, onOpen }: { g: GarmentRow; onOpen: () => void }) {
  return (
    <button type="button" className={`${s.tile} ${g.archived_at ? s.tileArchived : ""}`} onClick={onOpen}>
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
          {g.category} · {g.type} · ×{g.quantity}
        </span>
        <span className={s.small}>
          {g.design_count ?? 0} design{g.design_count === 1 ? "" : "s"}
          {g.adjustment_count ? ` · ${g.adjustment_count} adjustment${g.adjustment_count === 1 ? "" : "s"}` : ""}
        </span>
      </span>
    </button>
  );
}

function GarmentDetailView({ id }: { id: string }) {
  const { order, refresh, readOnly } = useOrder();
  const { data, setData, error, reload } = useLoad<GarmentDetail>(`/orders/${order.id}/garments/${id}`);
  const [editing, setEditing] = useState(false);
  const [measuring, setMeasuring] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const action = useAction(() => void refresh());

  if (error) {
    return (
      <div className={s.stack}>
        <Link href={sectionHref(order.id, "garments")} className={s.back}>
          ← All garments
        </Link>
        <LoadError message={error.status === 404 ? "This garment isn’t part of this order." : error.message} retry={error.status === 404 ? undefined : reload} />
      </div>
    );
  }
  if (!data) return <Skeleton rows={4} label="Loading garment" />;
  const { garment: g, measurements } = data;
  const archived = Boolean(g.archived_at);

  async function setShared(shared: boolean) {
    const out = await action.run(() => api<{ measurements: Measurements }>(`/orders/${order.id}/measurements/visibility`, { body: { shared } }));
    if (out && data) setData({ ...data, measurements: out.measurements });
  }

  async function archive(next: boolean) {
    const out = await action.run(() => api<{ garment: GarmentRow }>(`/orders/${order.id}/garments/${g.id}/archive`, { body: { archived: next } }));
    if (out) {
      setConfirmArchive(false);
      void reload();
    }
  }

  return (
    <div className={s.stack}>
      <Link href={sectionHref(order.id, "garments")} className={s.back}>
        ← All garments
      </Link>
      {action.error && !confirmArchive && <Alert title="That didn’t go through">{action.error}</Alert>}
      <div className={s.grid}>
        <div className={s.stack}>
          <Card
            title={g.name}
            id="garment"
            action={
              <div className={s.row}>
                {archived && <Badge tone="neutral">Archived</Badge>}
                {!readOnly && !archived && (
                  <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
                    Edit
                  </Button>
                )}
              </div>
            }
          >
            <dl className={s.dl}>
              <dt>Category</dt>
              <dd>
                {g.category} · {g.type}
              </dd>
              <dt>Quantity</dt>
              <dd>{g.quantity}</dd>
              {g.price != null && (
                <>
                  <dt>Price (each)</dt>
                  <dd className={s.money}>{formatMoney(g.price, order.currency)}</dd>
                </>
              )}
              <dt>Added</dt>
              <dd>{dateTime(g.created_at)}</dd>
            </dl>
            {g.description && <p className={s.body}>{g.description}</p>}
          </Card>

          <Card title="Designs & references" id="garment-designs" action={!readOnly && !archived && <Link href={sectionHref(order.id, "garments", null, "design")} className={s.link}>Upload in Garments</Link>}>
            {g.designs.length ? (
              <ul className={s.list}>
                {g.designs.map((d) => (
                  <li key={d.id} className={s.listItem}>
                    <Link href={sectionHref(order.id, "garments", d.id, "design")} className={s.rowLink}>
                      <span className={s.listBody}>
                        <span className={s.listTitle}>
                          {d.title} · v{d.version}
                        </span>
                        <span className={s.small}>{d.visibility === "customer" ? "Shared with customer" : "Private"}</span>
                      </span>
                      <Badge tone={DESIGN_STATUS[d.status].tone}>{DESIGN_STATUS[d.status].label}</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={s.muted}>No designs linked to this garment yet.</p>
            )}
          </Card>

          <Card title="Comments" id="garment-comments">
            <CommentThread orderId={order.id} contextType="garment" contextId={g.id} readOnly={readOnly} subject="this garment" />
          </Card>

          <Card title="Fittings & adjustments" id="garment-related">
            {g.fittings.length === 0 && g.adjustments.length === 0 && <p className={s.muted}>No fittings or adjustment requests for this garment.</p>}
            <ul className={s.list}>
              {g.fittings.map((f) => (
                <li key={f.id} className={s.listItem}>
                  <Link href={sectionHref(order.id, "production", f.id, "fittings")} className={s.rowLink}>
                    <span className={s.listTitle}>{f.title}</span>
                    <span className={s.small}>{dateTime(f.starts_at)}</span>
                  </Link>
                </li>
              ))}
              {g.adjustments.map((a) => (
                <li key={a.id} className={s.listItem}>
                  <Link href={sectionHref(order.id, "production", a.id, "alterations")} className={s.rowLink}>
                    <span className={s.listTitle}>{a.title}</span>
                    <Badge tone={ADJUSTMENT_STATUS[a.status].tone}>{ADJUSTMENT_STATUS[a.status].label}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <div className={s.stack}>
          <Card
            title={
              <span className={s.row}>
                Measurements {!measurements.shared && <PrivateTag />}
              </span>
            }
            id="measurements"
            action={!readOnly && <Button size="sm" variant="secondary" onClick={() => setMeasuring(true)}>{measurements.profile ? "Update" : "Record"}</Button>}
          >
            <p className={s.small}>Measurements belong to the order, so they apply to every garment in it.</p>
            {measurements.profile ? (
              <MeasurementTable profile={measurements.profile} />
            ) : (
              <p className={s.muted}>No measurements recorded for this order.</p>
            )}
            {!readOnly && measurements.profile && (
              <Toggle checked={measurements.shared} onChange={(v) => void setShared(v)} label="Share read-only with the customer" disabled={action.busy} />
            )}
          </Card>
          {!readOnly && (
            <Card title="Manage" id="manage-garment">
              {archived ? (
                <div>
                  <Button size="sm" variant="secondary" loading={action.busy} onClick={() => void archive(false)}>
                    Restore garment
                  </Button>
                </div>
              ) : (
                <>
                  <p className={s.small}>Archiving keeps this garment’s designs, fittings and adjustment history. It’s hidden from the customer.</p>
                  <div>
                    <Button size="sm" variant="secondary" onClick={() => setConfirmArchive(true)}>
                      Archive garment
                    </Button>
                  </div>
                </>
              )}
            </Card>
          )}
        </div>
      </div>

      <GarmentForm
        open={editing}
        garment={g}
        onClose={() => setEditing(false)}
        onSaved={() => {
          setEditing(false);
          void reload();
        }}
      />
      <MeasurementForm
        open={measuring}
        current={measurements}
        onClose={() => setMeasuring(false)}
        onSaved={(m) => {
          setMeasuring(false);
          setData({ ...data, measurements: m });
        }}
      />
      <Modal
        open={confirmArchive}
        onClose={() => setConfirmArchive(false)}
        tone="danger"
        title={`Archive ${g.name}?`}
        actions={
          <>
            <Button variant="secondary" onClick={() => setConfirmArchive(false)}>
              Cancel
            </Button>
            <Button variant="destructive" loading={action.busy} loadingLabel="Archiving…" onClick={() => void archive(true)}>
              Archive
            </Button>
          </>
        }
      >
        It leaves the order and the customer’s view. Nothing is deleted, and you can restore it.
        {action.error && <span className={s.fieldError}> {action.error}</span>}
      </Modal>
    </div>
  );
}

function MeasurementTable({ profile }: { profile: NonNullable<Measurements["profile"]> }) {
  const show = (cm: number) => (profile.unit === "in" ? `${Math.round((cm / IN_TO_CM) * 10) / 10} in` : `${Math.round(cm * 10) / 10} cm`);
  return (
    <div className={s.stackTight}>
      <p className={s.small}>
        Version {profile.version} · {dateTime(profile.created_at)}
      </p>
      <dl className={s.dl}>
        {Object.entries(profile.values).map(([k, v]) => (
          <div key={k} style={{ display: "contents" }}>
            <dt>{MEASUREMENT_LABELS[k] ?? k}</dt>
            <dd className={s.money}>{show(v)}</dd>
          </div>
        ))}
      </dl>
      {profile.notes && <p className={s.note}>{profile.notes}</p>}
    </div>
  );
}

function MeasurementForm({ open, current, onClose, onSaved }: { open: boolean; current: Measurements; onClose: () => void; onSaved: (m: Measurements) => void }) {
  const { order } = useOrder();
  const action = useAction();
  const [unit, setUnit] = useState<"in" | "cm">("in");
  const [values, setValues] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!open) return;
    const p = current.profile;
    const u = p?.unit ?? "in";
    setUnit(u);
    setValues(Object.fromEntries(Object.entries(p?.values ?? {}).map(([k, cm]) => [k, String(u === "in" ? Math.round((cm / IN_TO_CM) * 10) / 10 : Math.round(cm * 10) / 10)])));
    setNotes(p?.notes ?? "");
    action.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function save() {
    const cm: Record<string, number> = {};
    for (const [k, v] of Object.entries(values)) {
      const n = Number(v);
      if (v.trim() && Number.isFinite(n)) cm[k] = Math.round((unit === "in" ? n * IN_TO_CM : n) * 100) / 100;
    }
    const out = await action.run(() => api<{ measurements: Measurements }>(`/orders/${order.id}/measurements`, { method: "PUT", body: { values: cm, unit, notes: notes || null } }));
    if (out) onSaved(out.measurements);
  }

  return (
    <Drawer open={open} onClose={onClose} title="Measurements">
      <form
        className={s.form}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {action.error && <Alert title="Not saved">{action.fields.values ?? action.error}</Alert>}
        <p className={s.small}>Saving creates a new version. Earlier orders keep the version they used.</p>
        <Segmented label="Unit" value={unit} onChange={(v) => setUnit(v)} options={[{ value: "in", label: "Inches" }, { value: "cm", label: "Centimetres" }]} size="sm" />
        {MEASUREMENT_GROUPS.map((group) => (
          <fieldset key={group.region} style={{ border: 0, margin: 0, padding: 0 }} className={s.stackTight}>
            <legend className={s.eyebrow} style={{ marginBottom: 8 }}>
              {group.region}
            </legend>
            <div className={s.grid2}>
              {group.fields.map((k) => (
                <TextField key={k} label={`${MEASUREMENT_LABELS[k]} (${unit})`} inputMode="decimal" value={values[k] ?? ""} onChange={(e) => setValues({ ...values, [k]: e.target.value.replace(/[^\d.]/g, "") })} />
              ))}
            </div>
          </fieldset>
        ))}
        <TextArea label="Notes (private)" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={1000} />
        <div className={s.formActions}>
          <Button type="submit" loading={action.busy} loadingLabel="Saving…" disabled={!Object.values(values).some((v) => v.trim())}>
            Save new version
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Drawer>
  );
}

const CATEGORIES = Object.keys(GARMENT_CATEGORIES);

function GarmentForm({ open, garment, onClose, onSaved }: { open: boolean; garment?: GarmentRow; onClose: () => void; onSaved: (g: GarmentRow) => void }) {
  const { order } = useOrder();
  const action = useAction();
  const [f, setF] = useState({ name: "", category: CATEGORIES[0]!, type: "", quantity: 1, price: "", description: "" });

  useEffect(() => {
    if (!open) return;
    setF(
      garment
        ? { name: garment.name, category: garment.category, type: garment.type, quantity: garment.quantity, price: moneyInput(garment.price), description: garment.description ?? "" }
        : { name: "", category: CATEGORIES[0]!, type: "", quantity: 1, price: "", description: "" },
    );
    action.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function save() {
    const body = { name: f.name, category: f.category, type: f.type || f.name, quantity: f.quantity, price: parseMoney(f.price), description: f.description || null };
    const out = await action.run(() =>
      garment
        ? api<{ garment: GarmentRow }>(`/orders/${order.id}/garments/${garment.id}`, { method: "PATCH", body })
        : api<{ garment: GarmentRow }>(`/orders/${order.id}/garments`, { body }),
    );
    if (out) onSaved(out.garment);
  }

  const types = GARMENT_CATEGORIES[f.category] ?? [];
  return (
    <Drawer open={open} onClose={onClose} title={garment ? "Edit garment" : "Add garment"}>
      <form
        className={s.form}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {action.error && <Alert title="Not saved">{action.error}</Alert>}
        <div>
          <TextField label="Garment name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} required invalid={Boolean(action.fields.name)} />
          <FieldError message={action.fields.name} />
        </div>
        <Select label="Category" value={f.category} options={CATEGORIES.map((c) => ({ value: c, label: c }))} onChange={(v) => setF({ ...f, category: v, type: "" })} />
        <div>
          <Combobox label="Type" value={f.type} options={types} onChange={(v) => setF({ ...f, type: v })} customNoun="type" />
          <FieldError message={action.fields.type} />
        </div>
        <Stepper label="Quantity" value={f.quantity} onChange={(v) => setF({ ...f, quantity: v })} min={1} max={999} />
        <TextField label={`Price each (${order.currency}, optional)`} inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: formatTyping(e.target.value) })} />
        <TextArea label="Description (optional)" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} rows={3} maxLength={1000} />
        <div className={s.formActions}>
          <Button type="submit" loading={action.busy} loadingLabel="Saving…" disabled={!f.name.trim()}>
            {garment ? "Save changes" : "Add garment"}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
