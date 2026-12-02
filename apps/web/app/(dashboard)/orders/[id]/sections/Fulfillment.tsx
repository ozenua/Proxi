"use client";
import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Notice, Segmented } from "@/components/ui/Controls";
import { Select } from "@/components/ui/Select";
import { TextArea } from "@/components/ui/TextArea";
import { TextField } from "@/components/ui/TextField";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/order-flow";
import { dateTime, FULFILLMENT_STATUS, type Fulfillment as FulfillmentData } from "@/lib/workspace";
import { AttachmentList, Card, Checkbox, DateInput, FieldError, LoadError, Skeleton, useAction, useLoad } from "../../../ws";
import s from "../../../workspace.module.css";
import { useOrder } from "../OrderWorkspace";

/**
 * Collection & delivery (PRD §12, WS-ORD-11). The designer's status is
 * separate from the customer's receipt confirmation, and an open problem
 * stays visible until it's resolved.
 */
export function Fulfillment() {
  const { order, refresh, readOnly } = useOrder();
  const { data, setData, error, reload } = useLoad<{ fulfillment: FulfillmentData }>(`/orders/${order.id}/fulfillment`);
  const action = useAction(() => void refresh());
  const [f, setF] = useState({ method: "" as "" | "collection" | "delivery", status: "not_ready" as FulfillmentData["status"], date: "", window: "", address: "", address_visible: true, instructions: "", tracking_reference: "" });
  const [resolving, setResolving] = useState<string | null>(null);
  const [resolution, setResolution] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const d = data?.fulfillment;
    if (!d) return;
    setF({ method: d.method ?? "", status: d.status, date: d.date ?? "", window: d.window ?? "", address: d.address ?? "", address_visible: d.address_visible, instructions: d.instructions ?? "", tracking_reference: d.tracking_reference ?? "" });
  }, [data]);

  if (error) return <LoadError message={error.message} retry={reload} />;
  if (!data) return <Skeleton rows={4} label="Loading collection and delivery" />;
  const d = data.fulfillment;
  const delivery = f.method === "delivery";

  async function save() {
    setSaved(false);
    const out = await action.run(() =>
      api<{ fulfillment: FulfillmentData }>(`/orders/${order.id}/fulfillment`, {
        method: "PUT",
        body: { method: f.method || null, status: f.status, date: f.date || null, window: f.window || null, address: f.address || null, address_visible: f.address_visible, instructions: f.instructions || null, tracking_reference: f.tracking_reference || null },
      }),
    );
    if (out) {
      setData(out);
      setSaved(true);
    }
  }

  async function resolve(issueId: string) {
    const out = await action.run(() => api<{ fulfillment: FulfillmentData }>(`/orders/${order.id}/fulfillment/issues/${issueId}/resolve`, { body: { resolution } }));
    if (out) {
      setData(out);
      setResolving(null);
      setResolution("");
    }
  }

  return (
    <div className={s.grid}>
      <div className={s.stack}>
        {d.open_issues > 0 && (
          <Notice tone="warning" title={`${d.open_issues} reported problem${d.open_issues === 1 ? "" : "s"} still open`}>
            The order can’t be marked completed until every problem is resolved.
          </Notice>
        )}
        <Card title="Receipt" id="receipt">
          {d.receipt_confirmed_at ? (
            <p className={s.muted}>
              <Badge tone="success">Confirmed</Badge> The customer confirmed they received the order on {dateTime(d.receipt_confirmed_at)}.
            </p>
          ) : (
            <p className={s.muted}>The customer hasn’t confirmed receipt yet. Marking it delivered below doesn’t confirm it for them.</p>
          )}
        </Card>
        <Card title="Reported problems" id="issues">
          {d.issues.length ? (
            <ul className={s.list}>
              {d.issues.map((i) => (
                <li key={i.id} className={s.listItem} style={{ flexDirection: "column", alignItems: "stretch" }}>
                  <div className={s.rowBetween}>
                    <span className={s.small}>{dateTime(i.created_at)}</span>
                    <Badge tone={i.status === "open" ? "warning" : "success"}>{i.status === "open" ? "Open" : "Resolved"}</Badge>
                  </div>
                  <p className={s.body}>{i.description}</p>
                  <AttachmentList items={i.attachments} />
                  {i.resolution && (
                    <p className={`${s.note} ${s.noteCustomer}`}>
                      Your response{i.resolved_at ? ` (${dateTime(i.resolved_at)})` : ""}: {i.resolution}
                    </p>
                  )}
                  {i.status === "open" &&
                    !readOnly &&
                    (resolving === i.id ? (
                      <div className={s.stackTight}>
                        <TextArea label="How was it resolved? (customer can see)" value={resolution} onChange={(e) => setResolution(e.target.value)} rows={3} maxLength={2000} />
                        <div className={s.row}>
                          <Button size="sm" loading={action.busy} loadingLabel="Saving…" disabled={!resolution.trim()} onClick={() => void resolve(i.id)}>
                            Mark resolved
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setResolving(null)}>
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div>
                        <Button size="sm" variant="secondary" onClick={() => setResolving(i.id)}>
                          Respond and resolve
                        </Button>
                      </div>
                    ))}
                </li>
              ))}
            </ul>
          ) : (
            <p className={s.muted}>No problems reported.</p>
          )}
        </Card>
      </div>

      <Card title="Collection or delivery" id="details" action={<Badge tone={FULFILLMENT_STATUS[d.status].tone}>{FULFILLMENT_STATUS[d.status].label}</Badge>}>
        {readOnly ? (
          <dl className={s.dl}>
            <dt>Method</dt>
            <dd>{d.method ?? "Not set"}</dd>
            {d.date && (
              <>
                <dt>Date</dt>
                <dd>{formatDate(d.date)}</dd>
              </>
            )}
            {d.address && (
              <>
                <dt>Address</dt>
                <dd>{d.address}</dd>
              </>
            )}
          </dl>
        ) : (
          <form
            className={s.form}
            style={{ paddingBottom: 0 }}
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            {action.error && !resolving && <Alert title="Not saved">{action.error}</Alert>}
            {saved && !action.error && <p className={s.small} role="status">Saved. The customer was notified if they’ve been invited.</p>}
            <div>
              <Segmented label="Method" value={f.method || "none"} onChange={(v) => setF({ ...f, method: v === "none" ? "" : (v as "collection" | "delivery") })} options={[{ value: "collection", label: "Collection" }, { value: "delivery", label: "Delivery" }]} size="sm" />
              <FieldError message={action.fields.method} />
            </div>
            <Select label="Status" value={f.status} options={Object.entries(FULFILLMENT_STATUS).map(([value, v]) => ({ value, label: v.label }))} onChange={(v) => setF({ ...f, status: v as FulfillmentData["status"] })} />
            <DateInput label={delivery ? "Delivery date" : "Collection date"} value={f.date} onChange={(v) => setF({ ...f, date: v })} />
            <TextField label="Time window (e.g. 10am–2pm)" value={f.window} onChange={(e) => setF({ ...f, window: e.target.value })} maxLength={60} />
            <TextArea label={delivery ? "Delivery address" : "Collection location"} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} rows={2} maxLength={500} />
            <Checkbox label="Show this address to the customer" checked={f.address_visible} onChange={(v) => setF({ ...f, address_visible: v })} />
            {delivery && <TextField label="Tracking reference" value={f.tracking_reference} onChange={(e) => setF({ ...f, tracking_reference: e.target.value })} maxLength={120} />}
            <TextArea label="Instructions for the customer" value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} rows={3} maxLength={1000} />
            <div className={s.formActions}>
              <Button type="submit" loading={action.busy && !resolving} loadingLabel="Saving…">
                Save
              </Button>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}
