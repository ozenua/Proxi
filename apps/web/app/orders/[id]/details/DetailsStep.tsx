"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { FieldError } from "@/components/auth/AuthShell";
import { FlowActions, FlowShell } from "@/components/order-flow/FlowShell";
import { Alert } from "@/components/ui/Alert";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Combobox } from "@/components/ui/Combobox";
import { Stepper } from "@/components/ui/Controls";
import { Select } from "@/components/ui/Select";
import { TextArea } from "@/components/ui/TextArea";
import { TextField } from "@/components/ui/TextField";
import { api } from "@/lib/api";
import { currencySymbol, formatMoney, formatTyping, GARMENT_CATEGORIES, moneyInput, OCCASIONS, parseMoney, stepHref, type DraftOrder } from "@/lib/order-flow";
import { useDraft } from "../OrderDraftProvider";
import { continueTo, focusFirstError, useStepState } from "../useStepState";
import s from "../steps.module.css";

type GarmentDraft = { key: string; id: string | null; name: string; category: string; type: string; quantity: number; price: string; description: string };
type State = { title: string; reference: string; occasion: string; garments: GarmentDraft[]; open: string | null };
type Errors = Record<string, string | undefined>;

let seq = 0;
const newKey = () => `g${Date.now().toString(36)}${seq++}`;
const blankGarment = (): GarmentDraft => ({ key: newKey(), id: null, name: "", category: "", type: "", quantity: 1, price: "", description: "" });

function validate(st: State): Errors {
  const e: Errors = {};
  if (!st.title.trim()) e.title = "Enter an order name.";
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{2,19}$/.test(st.reference.trim())) e.reference = "Use 3–20 letters, numbers or dashes, e.g. ORD-0001.";
  if (st.garments.length === 0) e.garments = "Add at least one garment.";
  st.garments.forEach((g, i) => {
    if (!g.name.trim()) e[`garments.${i}.name`] = "Enter a garment name.";
    if (!g.category) e[`garments.${i}.category`] = "Choose a category.";
    if (!g.type.trim()) e[`garments.${i}.type`] = "Choose or type a garment type.";
  });
  return e;
}

const garmentHasError = (errors: Errors, i: number) => Object.keys(errors).some((k) => k.startsWith(`garments.${i}.`) && errors[k]);

/** Step 2 — order details & garments (Figma ORD-02). */
export function DetailsStep() {
  const router = useRouter();
  const { order, setOrder, workspaceName, currency, save, run } = useDraft();
  const money = order.pricing.currency ?? currency;
  const symbol = currencySymbol(money);

  const [st, update, clear] = useStepState<State>("details", () => {
    const garments = order.garments.length
      ? order.garments.map((g) => ({ key: g.id ?? newKey(), id: g.id, name: g.name, category: g.category, type: g.type, quantity: g.quantity, price: g.price != null ? `${symbol}${moneyInput(g.price)}` : "", description: g.description ?? "" }))
      : [blankGarment()];
    return {
      title: order.title ?? `${order.customer.first_name}’s order`,
      reference: order.reference,
      occasion: order.occasion ?? "",
      garments,
      open: garments[garments.length - 1].key,
    };
  });
  const [errors, setErrors] = useState<Errors>({});
  const [refEditable, setRefEditable] = useState(false);
  const [removed, setRemoved] = useState<{ garment: GarmentDraft; index: number } | null>(null);
  const [busy, setBusy] = useState<"continue" | "exit" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(undoTimer.current), []);

  const set = (patch: Partial<State>) => update((p) => ({ ...p, ...patch }));
  const setGarment = (key: string, patch: Partial<GarmentDraft>) =>
    update((p) => ({ ...p, garments: p.garments.map((g) => (g.key === key ? { ...g, ...patch } : g)) }));
  const clearErr = (...keys: string[]) => setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !keys.includes(k))));

  function addGarment() {
    const g = blankGarment();
    update((p) => ({ ...p, garments: [...p.garments, g], open: g.key }));
    clearErr("garments");
    requestAnimationFrame(() => document.getElementById(`garment-${g.key}-name`)?.focus());
  }

  function removeGarment(key: string) {
    const index = st.garments.findIndex((g) => g.key === key);
    setRemoved({ garment: st.garments[index], index });
    update((p) => ({ ...p, garments: p.garments.filter((g) => g.key !== key) }));
    clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setRemoved(null), 8000);
  }

  function undoRemove() {
    if (!removed) return;
    update((p) => {
      const garments = [...p.garments];
      garments.splice(removed.index, 0, removed.garment);
      return { ...p, garments, open: removed.garment.key };
    });
    setRemoved(null);
  }

  async function persist(): Promise<boolean> {
    setFormError(null);
    const e = validate(st);
    setErrors(e);
    if (Object.keys(e).length) {
      // Open the first garment with a problem so its error is visible.
      const bad = st.garments.findIndex((_, i) => garmentHasError(e, i));
      if (bad >= 0) set({ open: st.garments[bad].key });
      focusFirstError();
      return false;
    }
    const res = await run(() =>
      api<DraftOrder>(`/orders/${order.id}/draft/details`, {
        method: "PUT",
        body: {
          title: st.title,
          reference: st.reference,
          occasion: st.occasion || null,
          garments: st.garments.map((g) => ({ id: g.id, name: g.name, category: g.category, type: g.type, quantity: g.quantity, price: parseMoney(g.price), description: g.description || null })),
        },
      }),
    );
    if (!res.ok) {
      if (res.error.code === "VALIDATION_ERROR") {
        setErrors(res.error.fields);
        focusFirstError();
      } else setFormError(res.error.message);
      return false;
    }
    clear();
    setOrder(res.data);
    return true;
  }

  async function onContinue(e: FormEvent) {
    e.preventDefault();
    setBusy("continue");
    if (await persist()) router.push(continueTo(order.id, "measurements"));
    else setBusy(null);
  }

  async function saveAndExit() {
    setBusy("exit");
    // Incomplete steps stay on this device; complete ones are saved first.
    if (Object.keys(validate(st)).length === 0 && !(await persist())) return setBusy(null);
    router.push("/overview");
  }

  const hasErrors = Object.values(errors).some(Boolean);

  return (
    <FlowShell
      step={2}
      width={640}
      workspaceName={workspaceName}
      save={save}
      onSaveAndExit={saveAndExit}
      exiting={busy === "exit"}
      hasErrors={hasErrors}
      title={`What are you making for ${order.customer.first_name}?`}
      lead="Add each garment in this order. Several garments for the same occasion stay in one order."
    >
      <form className={s.stack} onSubmit={onContinue} noValidate>
        {formError && <Alert title="We couldn’t save the order details">{formError}</Alert>}

        <div className={s.row}>
          <div className={s.field}>
            <TextField label="Order name" name="title" value={st.title} maxLength={120} onChange={(e) => (set({ title: e.target.value }), clearErr("title"))} invalid={!!errors.title} errorId="title-error" />
            <FieldError id="title-error">{errors.title}</FieldError>
          </div>
          <div className={s.field}>
            <TextField
              label="Order reference"
              name="reference"
              value={st.reference}
              readOnly={!refEditable}
              spellCheck={false}
              maxLength={20}
              onChange={(e) => (set({ reference: e.target.value.toUpperCase() }), clearErr("reference"))}
              invalid={!!errors.reference}
              errorId="reference-error"
              trailing={
                !refEditable && (
                  <button
                    type="button"
                    className={s.textBtn}
                    onClick={() => {
                      setRefEditable(true);
                      requestAnimationFrame(() => document.querySelector<HTMLInputElement>('input[name="reference"]')?.select());
                    }}
                  >
                    Edit
                  </button>
                )
              }
            />
            <FieldError id="reference-error">{errors.reference}</FieldError>
          </div>
        </div>

        <Select label="Occasion (optional)" value={st.occasion || null} options={OCCASIONS.map((o) => ({ value: o, label: o }))} onChange={(v) => set({ occasion: v })} />

        <div className={s.sectionHead}>
          <h2 className={s.sectionTitle} id="garments-title">
            Garments <span className={s.countBadge}>{st.garments.length}</span>
          </h2>
        </div>
        <FieldError id="garments-error">{errors.garments}</FieldError>

        <ol className={s.stack} style={{ listStyle: "none", margin: 0, padding: 0 }} aria-labelledby="garments-title">
          {st.garments.map((g, i) => {
            const open = st.open === g.key;
            const invalid = garmentHasError(errors, i);
            const files = order.files.filter((f) => f.garment_id && f.garment_id === g.id && f.kind === "image");
            const summary = [g.type, g.category, `Qty ${g.quantity}`, parseMoney(g.price) != null && formatMoney(parseMoney(g.price), money)].filter(Boolean).join(" · ");
            return (
              <li key={g.key} className={`${s.garment} ${invalid ? s.garmentInvalid : ""}`}>
                <div className={s.garmentHead}>
                  <span className={s.num} aria-hidden="true">
                    {i + 1}
                  </span>
                  {open ? (
                    <span className={s.garmentName}>{g.name || `Garment ${i + 1}`}</span>
                  ) : (
                    <button type="button" className={s.garmentSummary} onClick={() => set({ open: g.key })} aria-expanded={false} aria-label={`Edit ${g.name || `garment ${i + 1}`}`}>
                      <span className={s.garmentName}>{g.name || `Garment ${i + 1}`}</span>
                      <span className={s.garmentMeta}>{invalid ? <span className={s.error}>Needs attention</span> : summary}</span>
                    </button>
                  )}
                  <span style={{ flex: open ? 1 : 0 }} />
                  {st.garments.length > 1 && (
                    <button type="button" className={s.iconBtn} onClick={() => removeGarment(g.key)} aria-label={`Remove ${g.name || `garment ${i + 1}`}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src="/icons/trash.svg" alt="" width={18} height={18} />
                    </button>
                  )}
                </div>

                {open && (
                  <>
                    <div className={s.field}>
                      <TextField id={`garment-${g.key}-name`} label="Garment name" value={g.name} maxLength={80} onChange={(e) => (setGarment(g.key, { name: e.target.value }), clearErr(`garments.${i}.name`))} invalid={!!errors[`garments.${i}.name`]} errorId={`g${i}-name-err`} />
                      <FieldError id={`g${i}-name-err`}>{errors[`garments.${i}.name`]}</FieldError>
                    </div>
                    <div className={s.row}>
                      <div className={s.field}>
                        <Select
                          label="Category"
                          value={g.category || null}
                          options={Object.keys(GARMENT_CATEGORIES).map((c) => ({ value: c, label: c }))}
                          onChange={(category) => {
                            // Changing category clears a type that no longer fits.
                            const keep = GARMENT_CATEGORIES[category]?.includes(g.type) || (g.type && !Object.values(GARMENT_CATEGORIES).flat().includes(g.type));
                            setGarment(g.key, { category, type: keep ? g.type : "" });
                            clearErr(`garments.${i}.category`);
                          }}
                          invalid={!!errors[`garments.${i}.category`]}
                          errorId={`g${i}-cat-err`}
                        />
                        <FieldError id={`g${i}-cat-err`}>{errors[`garments.${i}.category`]}</FieldError>
                      </div>
                      <div className={s.field}>
                        <Combobox
                          label="Garment type"
                          value={g.type}
                          options={GARMENT_CATEGORIES[g.category] ?? []}
                          group={g.category}
                          disabled={!g.category}
                          disabledHint="Choose a category first"
                          customNoun="type"
                          onChange={(type) => (setGarment(g.key, { type }), clearErr(`garments.${i}.type`))}
                          invalid={!!errors[`garments.${i}.type`]}
                          errorId={`g${i}-type-err`}
                        />
                        <FieldError id={`g${i}-type-err`}>{errors[`garments.${i}.type`]}</FieldError>
                      </div>
                    </div>
                    <div className={s.row}>
                      <Stepper label="Quantity" value={g.quantity} onChange={(quantity) => setGarment(g.key, { quantity })} />
                      <TextField label="Item price (optional)" inputMode="decimal" value={g.price} onChange={(e) => setGarment(g.key, { price: e.target.value.replace(/[^\d.]/g, "") ? `${symbol}${formatTyping(e.target.value)}` : "" })} />
                    </div>
                    <TextArea label="Description (optional)" value={g.description} maxLength={1000} onChange={(e) => setGarment(g.key, { description: e.target.value })} />
                    {files.length > 0 ? (
                      <div className={s.thumbs} aria-label="Reference images">
                        {files.map((f) => (
                          <span key={f.id}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={f.url} alt={f.title} />
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className={s.caption}>You can add reference images for this garment in Designs &amp; fabric.</p>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ol>

        {removed && (
          <div className={s.undo} role="status">
            <span>{removed.garment.name || "Garment"} removed</span>
            <button type="button" onClick={undoRemove}>
              Undo
            </button>
          </div>
        )}

        <button type="button" className={s.dashed} onClick={addGarment}>
          + Add another garment
        </button>

        <FlowActions>
          <ButtonLink href={stepHref(order.id, "customer")} variant="secondary">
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
