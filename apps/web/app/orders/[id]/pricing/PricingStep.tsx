"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FieldError } from "@/components/auth/AuthShell";
import { FlowActions, FlowShell } from "@/components/order-flow/FlowShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Controls";
import { Select } from "@/components/ui/Select";
import { TextField } from "@/components/ui/TextField";
import { api } from "@/lib/api";
import { CURRENCY_CODES, currencySymbol, formatMoney, formatTyping, moneyInput, parseMoney, PAYMENT_METHODS, PAYMENT_STATUS, stepHref, type DraftOrder } from "@/lib/order-flow";
import { useDraft } from "../OrderDraftProvider";
import { continueTo, focusFirstError, useStepState } from "../useStepState";
import s from "../steps.module.css";

type PaymentDraft = { key: string; amount: string; received_at: string; method: string; note: string };
type State = { currency: string; total: string; deposit: string; depositDue: string; payments: PaymentDraft[]; confirmOver: boolean };

let seq = 0;
const key = () => `p${Date.now().toString(36)}${seq++}`;
const blank = (): PaymentDraft => ({ key: key(), amount: "", received_at: "", method: "Cash", note: "" });

/** Step 6 — pricing & deposit (Figma ORD-06). Everything here is optional. */
export function PricingStep() {
  const router = useRouter();
  const { order, setOrder, workspaceName, currency: workspaceCurrency, save, run } = useDraft();
  const pr = order.pricing;
  const itemTotal = order.garments.reduce((sum, g) => sum + (g.price ?? 0) * g.quantity, 0);

  const [st, update, clear] = useStepState<State>("pricing", () => {
    const currency = pr.currency ?? workspaceCurrency;
    const sym = currencySymbol(currency);
    const withSym = (minor: number | null) => (minor == null ? "" : `${sym} ${moneyInput(minor)}`);
    return {
      currency,
      // Pre-filled from garment item prices when there's no total yet.
      total: withSym(pr.summary.total ?? (itemTotal > 0 ? itemTotal : null)),
      deposit: withSym(pr.summary.deposit_required),
      depositDue: pr.deposit_due ?? "",
      payments: pr.payments.length
        ? pr.payments.map((p) => ({ key: p.id ?? key(), amount: withSym(p.amount), received_at: p.received_at ?? "", method: p.method, note: p.note ?? "" }))
        : [blank()],
      confirmOver: pr.payments.some((p) => p.kind === "overpayment"),
    };
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<"continue" | "exit" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const sym = currencySymbol(st.currency);
  const name = order.customer.first_name;

  const money = (v: string) => (v.replace(/[^\d.]/g, "") ? `${sym} ${formatTyping(v)}` : "");
  const set = (patch: Partial<State>) => update((p) => ({ ...p, ...patch }));
  const setPayment = (k: string, patch: Partial<PaymentDraft>) => update((p) => ({ ...p, payments: p.payments.map((x) => (x.key === k ? { ...x, ...patch } : x)) }));
  const clearErr = (k: string) => setErrors((e) => ({ ...e, [k]: "" }));

  const total = parseMoney(st.total);
  const deposit = parseMoney(st.deposit);
  const entered = st.payments.filter((p) => parseMoney(p.amount));
  const paid = entered.reduce((sum, p) => sum + (parseMoney(p.amount) ?? 0), 0);
  const over = total != null && paid > total ? paid - total : 0;
  const status = total == null ? (paid > 0 ? "partially_paid" : "unpaid") : paid === 0 ? "unpaid" : paid < total ? "partially_paid" : paid === total ? "fully_paid" : "overpaid";
  const progress = total ? Math.min(100, (paid / total) * 100) : 0;

  function changeCurrency(currency: string) {
    const nextSym = currencySymbol(currency);
    const swap = (v: string) => (v ? v.replace(sym, nextSym) : v);
    update((p) => ({ ...p, currency, total: swap(p.total), deposit: swap(p.deposit), payments: p.payments.map((x) => ({ ...x, amount: swap(x.amount) })) }));
  }

  async function persist(): Promise<boolean> {
    setFormError(null);
    const e: Record<string, string> = {};
    if (total != null && deposit != null && deposit > total) e.deposit_required = "The deposit can’t be more than the total.";
    st.payments.forEach((p, i) => {
      if (parseMoney(p.amount) && !p.received_at) e[`payments.${i}.received_at`] = "Add the date this payment was received.";
    });
    setErrors(e);
    if (Object.keys(e).length) return (focusFirstError(), false);
    if (over && !st.confirmOver) {
      document.getElementById("overpayment")?.focus();
      return false;
    }
    const res = await run(() =>
      api<DraftOrder>(`/orders/${order.id}/draft/pricing`, {
        method: "PUT",
        body: {
          currency: st.currency,
          total,
          deposit_required: deposit,
          deposit_due: st.depositDue || null,
          payments: entered.map((p) => ({ amount: parseMoney(p.amount), received_at: p.received_at, method: p.method, note: p.note || null })),
          confirm_overpayment: st.confirmOver,
        },
      }),
    );
    if (!res.ok) {
      if (res.error.code === "VALIDATION_ERROR") setErrors(res.error.fields);
      else if (res.error.code !== "OVERPAYMENT_UNCONFIRMED") setFormError(res.error.message);
      return false;
    }
    clear();
    setOrder(res.data);
    return true;
  }

  async function onContinue(e: FormEvent) {
    e.preventDefault();
    setBusy("continue");
    if (await persist()) router.push(continueTo(order.id, "review"));
    else setBusy(null);
  }

  async function saveAndExit() {
    setBusy("exit");
    await persist();
    router.push("/overview");
  }

  return (
    <FlowShell
      step={6}
      width={600}
      workspaceName={workspaceName}
      save={save}
      onSaveAndExit={saveAndExit}
      exiting={busy === "exit"}
      hasErrors={Object.values(errors).some(Boolean) || (over > 0 && !st.confirmOver)}
      title="Price and deposit."
      lead={`Record the agreed price and any deposit ${name} has paid. You can add payments later — everything here is optional.`}
    >
      <form className={s.stack} onSubmit={onContinue} noValidate>
        {formError && <Alert title="We couldn’t save pricing">{formError}</Alert>}

        <div className={s.priceRow}>
          <TextField label="Total order price" inputMode="decimal" value={st.total} onChange={(e) => (set({ total: money(e.target.value) }), clearErr("total"))} />
          <Select label="Currency" value={st.currency} options={CURRENCY_CODES.map((c) => ({ value: c, label: c }))} onChange={changeCurrency} />
        </div>
        {itemTotal > 0 && total !== itemTotal && (
          <p className={s.caption}>
            Garment prices add up to {formatMoney(itemTotal, st.currency)}.{" "}
            <button type="button" className={s.textBtn} onClick={() => set({ total: `${sym} ${moneyInput(itemTotal)}` })}>
              Use this total
            </button>
          </p>
        )}

        <div className={s.row}>
          <div className={s.field}>
            <TextField label="Deposit required (optional)" inputMode="decimal" value={st.deposit} onChange={(e) => (set({ deposit: money(e.target.value) }), clearErr("deposit_required"))} invalid={!!errors.deposit_required} errorId="deposit-err" />
            <FieldError id="deposit-err">{errors.deposit_required}</FieldError>
          </div>
          <TextField type="date" label="Deposit due (optional)" value={st.depositDue} onChange={(e) => set({ depositDue: e.target.value })} />
        </div>

        <p className={s.divider}>Payment received</p>
        {st.payments.map((p, i) => (
          <div key={p.key} className={st.payments.length > 1 ? s.payment : s.stack}>
            <div className={s.row}>
              <TextField id={`pay-${i}-amount`} label="Amount received" inputMode="decimal" value={p.amount} onChange={(e) => (setPayment(p.key, { amount: money(e.target.value) }), set({ confirmOver: false }))} />
              <div className={s.field}>
                <TextField type="date" label="Payment date" value={p.received_at} max={new Date().toISOString().slice(0, 10)} onChange={(e) => (setPayment(p.key, { received_at: e.target.value }), clearErr(`payments.${i}.received_at`))} invalid={!!errors[`payments.${i}.received_at`]} errorId={`pay-${i}-date`} />
                <FieldError id={`pay-${i}-date`}>{errors[`payments.${i}.received_at`]}</FieldError>
              </div>
            </div>
            <div className={s.row}>
              <Select label="Payment method" value={p.method} options={PAYMENT_METHODS.map((m) => ({ value: m, label: m }))} onChange={(method) => setPayment(p.key, { method })} />
              {st.payments.length > 1 && (
                <div style={{ flex: "0 0 auto", alignSelf: "center" }}>
                  <Button type="button" variant="ghost" size="sm" onClick={() => update((prev) => ({ ...prev, payments: prev.payments.filter((x) => x.key !== p.key) }))}>
                    Remove payment
                  </Button>
                </div>
              )}
            </div>
          </div>
        ))}
        <button type="button" className={s.dashed} onClick={() => update((p) => ({ ...p, payments: [...p.payments, blank()] }))}>
          + Add another payment
        </button>

        {over > 0 && (
          <div id="overpayment" tabIndex={-1}>
            <Notice
              tone="warning"
              title={st.confirmOver ? "Recorded as an overpayment" : "Payment is more than the agreed price"}
              actions={
                !st.confirmOver && (
                  <>
                    <Button type="button" variant="secondary" size="sm" onClick={() => set({ confirmOver: true })}>
                      Record as overpayment
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => document.getElementById(`pay-${Math.max(0, st.payments.length - 1)}-amount`)?.focus()}>
                      Edit amount
                    </Button>
                  </>
                )
              }
            >
              {formatMoney(paid, st.currency)} exceeds {formatMoney(total, st.currency)} by {formatMoney(over, st.currency)}.{!st.confirmOver && " Record it as an overpayment, or edit the amount."}
            </Notice>
          </div>
        )}

        <section className={s.summary} aria-labelledby="summary-title" aria-live="polite">
          <div className={s.summaryTop}>
            <span id="summary-title">Payment summary</span>
            <Badge tone={PAYMENT_STATUS[status].tone}>{PAYMENT_STATUS[status].label}</Badge>
          </div>
          <div>
            <p className={s.summaryTotal}>{total != null ? formatMoney(total, st.currency) : "No price yet"}</p>
            <p className={s.caption} style={{ color: "#bdbdbd" }}>
              Total agreed price
            </p>
          </div>
          <div className={s.bar} aria-hidden="true">
            <span style={{ width: `${progress}%`, background: over ? "#f0a83c" : undefined }} />
          </div>
          <dl className={s.summaryGrid}>
            <div>
              <dt>Deposit required</dt>
              <dd>{formatMoney(deposit, st.currency)}</dd>
            </div>
            <div>
              <dt>Amount paid</dt>
              <dd>{formatMoney(paid, st.currency)}</dd>
            </div>
            <div>
              <dt>{over ? "Overpaid by" : "Balance"}</dt>
              <dd style={over ? { color: "#f0a83c" } : undefined}>{over ? formatMoney(over, st.currency) : total != null ? formatMoney(total - paid, st.currency) : "—"}</dd>
            </div>
          </dl>
        </section>

        <FlowActions>
          <ButtonLink href={stepHref(order.id, "production")} variant="secondary">
            Back
          </ButtonLink>
          <Button loading={busy === "continue"} loadingLabel="Saving…" disabled={busy === "exit"}>
            Continue
          </Button>
        </FlowActions>
      </form>
    </FlowShell>
  );
}
