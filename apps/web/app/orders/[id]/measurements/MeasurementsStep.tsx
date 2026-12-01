"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { FlowActions, FlowShell } from "@/components/order-flow/FlowShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { ChoiceCards, Notice, Segmented } from "@/components/ui/Controls";
import { Select } from "@/components/ui/Select";
import { TextArea } from "@/components/ui/TextArea";
import { api } from "@/lib/api";
import { formatDate, IN_TO_CM, MEASUREMENT_GROUPS, MEASUREMENT_LABELS, MEASUREMENT_RANGE_IN, neededFor, stepHref, type DraftOrder } from "@/lib/order-flow";
import { useDraft } from "../OrderDraftProvider";
import { continueTo, focusFirstError, useStepState } from "../useStepState";
import s from "../steps.module.css";

type Unit = "in" | "cm";
type State = {
  mode: "now" | "existing" | "later" | null;
  unit: Unit;
  values: Record<string, string>;
  notes: string;
  visible: boolean;
  scope: string;
  confirmed: string[];
};

const round = (n: number) => Math.round(n * 10) / 10;
const toDisplay = (cm: number, unit: Unit) => String(round(unit === "cm" ? cm : cm / IN_TO_CM));
const toCm = (v: number, unit: Unit) => (unit === "cm" ? v : v * IN_TO_CM);

/** Step 3 — measurements (Figma ORD-03). */
export function MeasurementsStep() {
  const router = useRouter();
  const { order, setOrder, workspaceName, save, run } = useDraft();
  const m = order.measurements;
  const latest = m.latest_profile;
  const ownProfile = m.mode === "now" ? m.profile : null;

  const [st, update, clear] = useStepState<State>("measurements", () => {
    const base = ownProfile ?? null;
    const unit = (base?.unit ?? "in") as Unit;
    return {
      mode: m.mode,
      unit,
      values: base ? Object.fromEntries(Object.entries(base.values).map(([k, v]) => [k, toDisplay(v, unit)])) : {},
      notes: base?.notes ?? "",
      visible: m.visible,
      scope: "all",
      confirmed: [],
    };
  });
  const [busy, setBusy] = useState<"continue" | "exit" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const set = (patch: Partial<State>) => update((p) => ({ ...p, ...patch }));

  const scoped = st.scope === "all" ? order.garments : order.garments.filter((g) => g.id === st.scope);
  const needed = useMemo(() => neededFor(scoped), [scoped]);
  const name = order.customer.first_name;

  const parsed = Object.fromEntries(
    Object.entries(st.values)
      .map(([k, v]) => [k, Number(v)] as const)
      .filter(([, v]) => v > 0 && Number.isFinite(v)),
  );
  const outlier = (key: string) => {
    const v = parsed[key];
    if (v == null || st.confirmed.includes(key)) return null;
    const inches = st.unit === "in" ? v : v / IN_TO_CM;
    const [min, max] = MEASUREMENT_RANGE_IN[key] ?? [0, 999];
    return inches > max ? "Looks too high — check" : inches < min ? "Looks too low — check" : null;
  };
  const recorded = Object.keys(parsed).length;
  const missing = [...needed.keys()].filter((k) => parsed[k] == null);
  const outliers = Object.keys(parsed).filter((k) => outlier(k));

  function switchUnit(unit: Unit) {
    if (unit === st.unit) return;
    const values = Object.fromEntries(
      Object.entries(st.values).map(([k, v]) => {
        const n = Number(v);
        return [k, v && Number.isFinite(n) ? String(round(unit === "cm" ? n * IN_TO_CM : n / IN_TO_CM)) : v];
      }),
    );
    set({ unit, values });
  }

  function editAsNewVersion() {
    if (!latest) return;
    set({
      mode: "now",
      unit: latest.unit,
      values: Object.fromEntries(Object.entries(latest.values).map(([k, v]) => [k, toDisplay(v, latest.unit)])),
      notes: latest.notes ?? "",
    });
  }

  async function persist(): Promise<boolean> {
    setFormError(null);
    setAttempted(true);
    if (!st.mode) return false;
    if (st.mode === "now") {
      if (recorded === 0) {
        setFormError("Record at least one measurement, or choose “Add measurements later”.");
        return false;
      }
      if (outliers.length) {
        focusFirstError();
        return false;
      }
    }
    const body =
      st.mode === "now"
        ? { mode: "now", unit: st.unit, notes: st.notes, visible: st.visible, values: Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, round(toCm(v, st.unit))])) }
        : st.mode === "existing"
          ? { mode: "existing", profile_id: latest?.id, visible: st.visible }
          : { mode: "later", visible: false };
    const res = await run(() => api<DraftOrder>(`/orders/${order.id}/draft/measurements`, { method: "PUT", body }));
    if (!res.ok) {
      setFormError(res.error.code === "VALIDATION_ERROR" ? Object.values(res.error.fields)[0] ?? res.error.message : res.error.message);
      return false;
    }
    clear();
    setOrder(res.data);
    return true;
  }

  async function onContinue(e: FormEvent) {
    e.preventDefault();
    setBusy("continue");
    if (await persist()) router.push(continueTo(order.id, "designs"));
    else setBusy(null);
  }

  async function saveAndExit() {
    setBusy("exit");
    if (st.mode && (st.mode !== "now" || (recorded > 0 && outliers.length === 0)) && !(await persist())) return setBusy(null);
    router.push("/overview");
  }

  const continueLabel =
    st.mode === "now" ? "Save measurements & continue" : st.mode === "existing" ? `Use profile v${latest?.version} & continue` : st.mode === "later" ? "Continue without measurements" : "Continue";

  return (
    <FlowShell
      step={3}
      width={st.mode === "now" ? 700 : 560}
      workspaceName={workspaceName}
      save={save}
      onSaveAndExit={saveAndExit}
      exiting={busy === "exit"}
      hasErrors={attempted && outliers.length > 0}
      title="Let’s get the measurements."
      lead={`Record ${name}’s measurements now or add them later.`}
    >
      <form className={s.stack} onSubmit={onContinue} noValidate>
        {formError && <Alert title="We couldn’t save the measurements">{formError}</Alert>}

        <ChoiceCards
          name="measurement-mode"
          label="How do you want to add measurements?"
          value={st.mode}
          onChange={(mode) => set({ mode: mode as State["mode"] })}
          choices={[
            { value: "now", title: "Add measurements now", body: "Record measurements for the garments in this order." },
            {
              value: "existing",
              title: "Use an existing measurement profile",
              body: latest ? `${name} · Profile v${latest.version} · updated ${formatDate(latest.created_at.slice(0, 10))} · ${Object.keys(latest.values).length} measurements` : `No saved profile for ${name} yet.`,
              disabled: !latest,
            },
            { value: "later", title: "Add measurements later", body: "Continue now — garments will show “Measurements missing”." },
          ]}
        />

        {st.mode === "now" && (
          <>
            <div className={s.toolbar}>
              <div style={{ width: 240 }}>
                <Select
                  label="For"
                  value={st.scope}
                  options={[{ value: "all", label: `All garments (${order.garments.length})` }, ...order.garments.filter((g) => g.id).map((g) => ({ value: g.id!, label: g.name }))]}
                  onChange={(scope) => set({ scope })}
                />
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Segmented label="Who can see these measurements" size="sm" value={st.visible ? "customer" : "business"} onChange={(v) => set({ visible: v === "customer" })} options={[{ value: "business", label: "Business only" }, { value: "customer", label: "Customer visible" }]} />
                <Segmented label="Unit" size="sm" value={st.unit} onChange={switchUnit} options={[{ value: "in", label: "in" }, { value: "cm", label: "cm" }]} />
              </div>
            </div>
            <div className={s.chips}>
              <Badge tone="info">
                {recorded} of {Object.keys(MEASUREMENT_LABELS).length} recorded
              </Badge>
              {missing.length > 0 && <Badge tone="warning">{missing.length} needed for these garments</Badge>}
            </div>

            {MEASUREMENT_GROUPS.map((group) => {
              const done = group.fields.filter((k) => parsed[k] != null).length;
              return (
                <section key={group.region} className={s.region} aria-label={group.region}>
                  <div className={s.regionHead}>
                    {group.region}
                    <span className={s.regionCount}>
                      {done} of {group.fields.length}
                    </span>
                  </div>
                  <div className={s.mGrid}>
                    {group.fields.map((key) => {
                      const bad = outlier(key);
                      const isMissing = needed.has(key) && parsed[key] == null;
                      const id = `m-${key}`;
                      return (
                        <div key={key} className={s.mRow}>
                          <label className={s.mLabel} htmlFor={id}>
                            <span className={s.mName}>{MEASUREMENT_LABELS[key]}</span>
                            <span className={`${s.mHint} ${bad ? s.mHintBad : isMissing ? s.mHintMissing : ""}`} id={`${id}-hint`}>
                              {bad ?? (isMissing ? `Needed for ${needed.get(key)}` : "Optional")}
                            </span>
                          </label>
                          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            {bad && (
                              <button type="button" className={s.textBtn} onClick={() => set({ confirmed: [...st.confirmed, key] })}>
                                Keep
                              </button>
                            )}
                            <span className={`${s.mInput} ${bad ? s.mBad : isMissing ? s.mMissing : ""}`}>
                              <input
                                id={id}
                                inputMode="decimal"
                                value={st.values[key] ?? ""}
                                placeholder="—"
                                aria-describedby={`${id}-hint`}
                                aria-invalid={bad ? true : undefined}
                                onChange={(e) => {
                                  const v = e.target.value.replace(/[^\d.]/g, "");
                                  update((p) => ({ ...p, values: { ...p.values, [key]: v }, confirmed: p.confirmed.filter((c) => c !== key) }));
                                }}
                              />
                              <span aria-hidden="true">{st.unit}</span>
                            </span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
            <TextArea label="Measurement notes (optional)" value={st.notes} maxLength={1000} onChange={(e) => set({ notes: e.target.value })} />
          </>
        )}

        {st.mode === "existing" && latest && (
          <>
            <div className={s.card}>
              <div className={s.sectionHead}>
                <div>
                  <p className={s.garmentName}>
                    Profile v{latest.version} · {formatDate(latest.created_at.slice(0, 10))}
                  </p>
                  <p className={s.caption}>Earlier versions are kept in history.</p>
                </div>
                <Button type="button" variant="secondary" size="sm" onClick={editAsNewVersion}>
                  Edit as new version
                </Button>
              </div>
              <div className={s.mGrid}>
                {Object.entries(latest.values)
                  .slice(0, 6)
                  .map(([k, v]) => (
                    <div key={k} className={s.mRow}>
                      <span className={s.mLabel}>
                        <span className={s.mName}>{MEASUREMENT_LABELS[k] ?? k}</span>
                        <span className={s.mHint}>From profile v{latest.version}</span>
                      </span>
                      <span className={`${s.mInput} ${s.mReadonly}`}>
                        <input value={toDisplay(v, latest.unit)} readOnly aria-label={MEASUREMENT_LABELS[k] ?? k} />
                        <span aria-hidden="true">{latest.unit}</span>
                      </span>
                    </div>
                  ))}
              </div>
              {Object.keys(latest.values).length > 6 && <p className={s.caption}>+ {Object.keys(latest.values).length - 6} more measurements</p>}
            </div>
            <Notice tone="info" title="Measurements are versioned">
              Editing creates Profile v{latest.version + 1} for this order. Earlier orders keep the exact measurements they were made with.
            </Notice>
          </>
        )}

        {st.mode === "later" && (
          <Notice tone="warning" title={`${order.garments.length} garment${order.garments.length === 1 ? "" : "s"} will show “Measurements missing”`}>
            You can add them from the order’s Measurements tab before production starts. This won’t block publishing.
          </Notice>
        )}

        <FlowActions>
          <ButtonLink href={stepHref(order.id, "details")} variant="secondary">
            Back
          </ButtonLink>
          <Button loading={busy === "continue"} loadingLabel="Saving…" disabled={!st.mode || busy === "exit"}>
            {continueLabel}
          </Button>
        </FlowActions>
      </form>
    </FlowShell>
  );
}
