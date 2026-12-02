"use client";
import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Segmented } from "@/components/ui/Controls";
import { Drawer } from "@/components/ui/Drawer";
import { Select } from "@/components/ui/Select";
import { TextArea } from "@/components/ui/TextArea";
import { TextField } from "@/components/ui/TextField";
import { api } from "@/lib/api";
import { CURRENCY_CODES, formatDate, formatMoney, formatTyping, moneyInput, parseMoney, PAYMENT_METHODS, PAYMENT_STATUS } from "@/lib/order-flow";
import { newKey, PAYMENT_KIND, type PaymentRecord, type Payments as PaymentsData } from "@/lib/workspace";
import { Card, DateInput, Empty, FieldError, LoadError, PrivateTag, Skeleton, useAction, useLoad } from "../../../ws";
import s from "../../../workspace.module.css";
import { useOrder } from "../OrderWorkspace";

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Payments (PRD §11, WS-ORD-10). Records only: Proxi doesn't take money.
 * Totals come from the server; history is never edited — corrections and
 * refunds are new, linked records.
 */
export function Payments() {
  const { order, refresh, readOnly } = useOrder();
  const { data, setData, error, reload } = useLoad<PaymentsData>(`/orders/${order.id}/payments`);
  const [form, setForm] = useState<null | "price" | "payment" | PaymentRecord>(null);

  if (error) return <LoadError message={error.message} retry={reload} />;
  if (!data) return <Skeleton rows={4} label="Loading payments" />;
  const money = (v: number | null) => formatMoney(v, data.currency);
  const st = PAYMENT_STATUS[data.summary.status];
  const saved = (d: PaymentsData) => {
    setData(d);
    setForm(null);
    void refresh();
  };

  return (
    <div className={s.stack}>
      <Card
        title="Summary"
        id="summary"
        action={
          <div className={s.row}>
            <Badge tone={st.tone}>{st.label}</Badge>
            {!readOnly && (
              <Button size="sm" variant="secondary" onClick={() => setForm("price")}>
                {data.summary.total == null ? "Set price" : "Edit price"}
              </Button>
            )}
          </div>
        }
      >
        <div className={s.stats}>
          <div>
            <p className={s.eyebrow}>Order total</p>
            <p className={s.big}>{data.summary.total == null ? "Not set" : money(data.summary.total)}</p>
          </div>
          <div>
            <p className={s.eyebrow}>Recorded payments</p>
            <p className={s.big}>{money(data.summary.paid)}</p>
          </div>
          <div>
            <p className={s.eyebrow}>Outstanding</p>
            <p className={s.big}>{data.summary.balance == null ? "—" : money(data.summary.balance)}</p>
          </div>
        </div>
        <p className={s.small}>
          {data.currency}
          {data.summary.deposit_required != null ? ` · Deposit ${money(data.summary.deposit_required)}${data.deposit_due ? ` due ${formatDate(data.deposit_due)}` : ""}` : ""} · Proxi keeps records only; it doesn’t process payments.
        </p>
      </Card>

      <div className={s.grid}>
        <Card title="Payment history" id="history" action={!readOnly && <Button size="sm" onClick={() => setForm("payment")}>Record payment</Button>}>
          {data.payments.length ? (
            <ul className={s.list}>
              {data.payments.map((p) => {
                const original = p.corrects_id ? data.payments.find((x) => x.id === p.corrects_id) : null;
                return (
                  <li key={p.id} className={s.listItem} style={{ alignItems: "flex-start" }}>
                    <span className={s.listBody}>
                      <span className={s.listTitle}>
                        {PAYMENT_KIND[p.kind]}
                        {original ? ` of ${money(original.amount)} on ${formatDate(original.received_at)}` : ""}
                      </span>
                      <span className={s.small}>{[formatDate(p.received_at), p.method, p.reference].filter(Boolean).join(" · ")}</span>
                      {p.note && (
                        <span className={s.row}>
                          <PrivateTag>Internal</PrivateTag>
                          <span className={s.small}>{p.note}</span>
                        </span>
                      )}
                    </span>
                    <span className={s.stackTight} style={{ alignItems: "flex-end" }}>
                      <span className={`${s.listTitle} ${s.money} ${p.amount < 0 ? s.negative : ""}`}>{money(p.amount)}</span>
                      {!readOnly && (p.kind === "payment" || p.kind === "overpayment") && (
                        <button type="button" className={s.link} style={{ background: "none", border: 0, padding: 0, font: "inherit", fontSize: 13, cursor: "pointer" }} onClick={() => setForm(p)}>
                          Correct or refund
                        </button>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty title="No payments recorded">{data.summary.total == null ? "Set the order price, then record payments as you receive them." : "Record payments as you receive them, by cash, transfer or card."}</Empty>
          )}
        </Card>
        <Card title="Price breakdown" id="breakdown">
          {data.breakdown.length ? (
            <dl className={s.dl} style={{ gridTemplateColumns: "minmax(0, 1fr) auto" }}>
              {data.breakdown.map((b) => (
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
            <p className={s.muted}>No garment prices set. Add prices on each garment if you want a breakdown.</p>
          )}
        </Card>
      </div>

      <PriceForm open={form === "price"} data={data} onClose={() => setForm(null)} onSaved={saved} />
      <PaymentForm open={form === "payment"} data={data} onClose={() => setForm(null)} onSaved={saved} />
      <CorrectionForm payment={typeof form === "object" ? form : null} data={data} onClose={() => setForm(null)} onSaved={saved} />
    </div>
  );
}

function PriceForm({ open, data, onClose, onSaved }: { open: boolean; data: PaymentsData; onClose: () => void; onSaved: (d: PaymentsData) => void }) {
  const { order } = useOrder();
  const action = useAction();
  const [f, setF] = useState({ currency: data.currency, total: "", deposit: "", deposit_due: "" });
  useEffect(() => {
    if (open) {
      setF({ currency: data.currency, total: moneyInput(data.summary.total), deposit: moneyInput(data.summary.deposit_required), deposit_due: data.deposit_due ?? "" });
      action.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  async function save() {
    const out = await action.run(() =>
      api<PaymentsData>(`/orders/${order.id}/pricing`, { method: "PUT", body: { currency: f.currency, total: parseMoney(f.total), deposit_required: parseMoney(f.deposit), deposit_due: f.deposit_due || null } }),
    );
    if (out) onSaved(out);
  }
  return (
    <Drawer open={open} onClose={onClose} title="Order price">
      <form
        className={s.form}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {action.error && <Alert title="Not saved">{action.error}</Alert>}
        <Select label="Currency" value={f.currency} options={CURRENCY_CODES.map((c) => ({ value: c, label: c }))} onChange={(v) => setF({ ...f, currency: v })} />
        <TextField label="Order total" inputMode="decimal" value={f.total} onChange={(e) => setF({ ...f, total: formatTyping(e.target.value) })} />
        <div>
          <TextField label="Deposit required (optional)" inputMode="decimal" value={f.deposit} onChange={(e) => setF({ ...f, deposit: formatTyping(e.target.value) })} invalid={Boolean(action.fields.deposit_required)} />
          <FieldError message={action.fields.deposit_required} />
        </div>
        <DateInput label="Deposit due (optional)" value={f.deposit_due} onChange={(v) => setF({ ...f, deposit_due: v })} />
        {data.payments.length > 0 && <p className={s.small}>Payments are already recorded. Changing the price recalculates the balance and is noted in Activity.</p>}
        <div className={s.formActions}>
          <Button type="submit" loading={action.busy} loadingLabel="Saving…">
            Save price
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Drawer>
  );
}

function PaymentForm({ open, data, onClose, onSaved }: { open: boolean; data: PaymentsData; onClose: () => void; onSaved: (d: PaymentsData) => void }) {
  const { order } = useOrder();
  const action = useAction();
  // One key per form opening: a double click or retry records the payment once.
  const [key, setKey] = useState(newKey());
  const [f, setF] = useState({ amount: "", received_at: today(), method: "Bank transfer", reference: "", note: "" });
  useEffect(() => {
    if (open) {
      setKey(newKey());
      setF({ amount: "", received_at: today(), method: "Bank transfer", reference: "", note: "" });
      action.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  async function save() {
    const out = await action.run(() =>
      api<PaymentsData>(`/orders/${order.id}/payments`, { body: { amount: parseMoney(f.amount) ?? 0, received_at: f.received_at, method: f.method, reference: f.reference || null, note: f.note || null, client_key: key } }),
    );
    if (out) onSaved(out);
  }
  const amount = parseMoney(f.amount) ?? 0;
  const over = data.summary.balance != null && amount > data.summary.balance;
  return (
    <Drawer open={open} onClose={onClose} title="Record a payment">
      <form
        className={s.form}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {action.error && <Alert title="Not recorded">{action.error}</Alert>}
        <div>
          <TextField label={`Amount received (${data.currency})`} inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: formatTyping(e.target.value) })} invalid={Boolean(action.fields.amount)} required />
          <FieldError message={action.fields.amount} />
          {over && <p className={s.small}>This is more than the outstanding balance ({formatMoney(data.summary.balance, data.currency)}).</p>}
        </div>
        <DateInput label="Date received" value={f.received_at} onChange={(v) => setF({ ...f, received_at: v })} error={action.fields.received_at} required />
        <Select label="Method" value={f.method} options={PAYMENT_METHODS.map((m) => ({ value: m, label: m }))} onChange={(v) => setF({ ...f, method: v })} />
        <TextField label="Reference (customer can see)" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} maxLength={120} />
        <TextArea label="Internal note (optional)" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} rows={2} maxLength={300} />
        <div className={s.formActions}>
          <Button type="submit" loading={action.busy} loadingLabel="Recording…" disabled={amount <= 0 || !f.received_at}>
            Record payment
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Drawer>
  );
}

function CorrectionForm({ payment, data, onClose, onSaved }: { payment: PaymentRecord | null; data: PaymentsData; onClose: () => void; onSaved: (d: PaymentsData) => void }) {
  const { order } = useOrder();
  const action = useAction();
  const [key, setKey] = useState(newKey());
  const [f, setF] = useState({ kind: "refund" as "refund" | "correction", direction: "less" as "less" | "more", amount: "", received_at: today(), reason: "" });
  useEffect(() => {
    if (payment) {
      setKey(newKey());
      setF({ kind: "refund", direction: "less", amount: "", received_at: today(), reason: "" });
      action.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payment]);
  if (!payment) return <Drawer open={false} onClose={onClose} title="Correct payment">{null}</Drawer>;
  const amount = parseMoney(f.amount) ?? 0;
  async function save() {
    const signed = f.kind === "refund" ? amount : f.direction === "less" ? -amount : amount;
    const out = await action.run(() => api<PaymentsData>(`/orders/${order.id}/payments/${payment!.id}/corrections`, { body: { kind: f.kind, amount: signed, received_at: f.received_at, reason: f.reason, client_key: key } }));
    if (out) onSaved(out);
  }
  return (
    <Drawer open onClose={onClose} title="Correct or refund">
      <form
        className={s.form}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <p className={s.muted}>
          {formatMoney(payment.amount, data.currency)} received {formatDate(payment.received_at)} by {payment.method}. The original record stays as it is; this adds a linked entry.
        </p>
        {action.error && <Alert title="Not recorded">{action.error}</Alert>}
        <Segmented label="Type" value={f.kind} onChange={(v) => setF({ ...f, kind: v })} options={[{ value: "refund", label: "Refund" }, { value: "correction", label: "Correction" }]} size="sm" />
        {f.kind === "correction" && (
          <Segmented label="Direction" value={f.direction} onChange={(v) => setF({ ...f, direction: v })} options={[{ value: "less", label: "Received less" }, { value: "more", label: "Received more" }]} size="sm" />
        )}
        <div>
          <TextField label={f.kind === "refund" ? `Amount refunded (${data.currency})` : `Difference (${data.currency})`} inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: formatTyping(e.target.value) })} required invalid={Boolean(action.fields.amount)} />
          <FieldError message={action.fields.amount} />
        </div>
        <DateInput label="Date" value={f.received_at} onChange={(v) => setF({ ...f, received_at: v })} />
        <div>
          <TextArea label="Reason (internal)" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} rows={2} maxLength={300} required invalid={Boolean(action.fields.reason)} />
          <FieldError message={action.fields.reason} />
        </div>
        <div className={s.formActions}>
          <Button type="submit" loading={action.busy} loadingLabel="Recording…" disabled={amount <= 0 || !f.reason.trim()}>
            Record {f.kind}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
