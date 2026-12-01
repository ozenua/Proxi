"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FieldError } from "@/components/auth/AuthShell";
import { FlowActions, FlowShell } from "@/components/order-flow/FlowShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { KebabMenu, Notice } from "@/components/ui/Controls";
import { Modal } from "@/components/ui/Modal";
import { TextField } from "@/components/ui/TextField";
import { api } from "@/lib/api";
import { DEFAULT_STAGES, formatDate, STAGE_STATUS, stepHref, type DraftOrder, type StageStatus } from "@/lib/order-flow";
import { useDraft } from "../OrderDraftProvider";
import { continueTo, focusFirstError, useStepState } from "../useStepState";
import s from "../steps.module.css";

type StageDraft = { key: string; name: string; status: StageStatus; expected_date: string; completed_at: string; visible: boolean; note: string };
type Dates = { production_start: string; first_fitting: string; final_fitting: string; expected_completion: string; collection_date: string };
type State = { dates: Dates; stages: StageDraft[] };

let seq = 0;
const key = () => `s${Date.now().toString(36)}${seq++}`;
const today = () => new Date().toISOString().slice(0, 10);
const defaults = (): StageDraft[] => DEFAULT_STAGES.map((name) => ({ key: key(), name, status: "not_started", expected_date: "", completed_at: "", visible: true, note: "" }));

/** Evenly spread suggested dates between start and completion. */
function suggestDates(stages: StageDraft[], start: string, end: string) {
  const a = new Date(`${start}T00:00:00Z`).getTime();
  const b = new Date(`${end}T00:00:00Z`).getTime();
  const active = stages.filter((st) => st.status !== "skipped");
  const step = active.length > 1 ? (b - a) / (active.length - 1) : 0;
  let i = 0;
  return stages.map((st) => {
    if (st.status === "skipped") return st;
    const date = new Date(a + step * i++).toISOString().slice(0, 10);
    return st.expected_date ? st : { ...st, expected_date: date };
  });
}

/** Step 5 — production timeline (Figma ORD-05). */
export function ProductionStep() {
  const router = useRouter();
  const { order, setOrder, workspaceName, save, run } = useDraft();
  const p = order.production;
  const [st, update, clear] = useStepState<State>("production", () => ({
    dates: {
      production_start: p.production_start ?? "",
      first_fitting: p.first_fitting ?? "",
      final_fitting: p.final_fitting ?? "",
      expected_completion: p.expected_completion ?? "",
      collection_date: p.collection_date ?? "",
    },
    stages: p.stages.length
      ? p.stages.map((x) => ({ key: x.id ?? key(), name: x.name, status: x.status, expected_date: x.expected_date ?? "", completed_at: x.completed_at ?? "", visible: x.visible, note: x.note ?? "" }))
      : defaults(),
  }));
  const [editing, setEditing] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<StageDraft | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<"continue" | "exit" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const name = order.customer.first_name;

  const setDate = (k: keyof Dates, v: string) => {
    update((prev) => ({ ...prev, dates: { ...prev.dates, [k]: v } }));
    setErrors((e) => ({ ...e, [k]: "" }));
  };
  const setStage = (k: string, patch: Partial<StageDraft>) => update((prev) => ({ ...prev, stages: prev.stages.map((x) => (x.key === k ? { ...x, ...patch } : x)) }));
  const move = (k: string, dir: -1 | 1) =>
    update((prev) => {
      const i = prev.stages.findIndex((x) => x.key === k);
      const j = i + dir;
      if (j < 0 || j >= prev.stages.length) return prev;
      const stages = [...prev.stages];
      [stages[i], stages[j]] = [stages[j], stages[i]];
      return { ...prev, stages };
    });

  const d = st.dates;
  const dateError = d.production_start && d.expected_completion && d.expected_completion < d.production_start ? "Completion can’t be before production starts." : "";
  const fittingLate = d.expected_completion && [d.first_fitting, d.final_fitting].some((f) => f && f > d.expected_completion);
  const active = st.stages.filter((x) => x.status !== "skipped").length;
  const skipped = st.stages.length - active;

  function addStage() {
    const st2: StageDraft = { key: key(), name: "", status: "not_started", expected_date: "", completed_at: "", visible: true, note: "" };
    update((prev) => ({ ...prev, stages: [...prev.stages, st2] }));
    setEditing(st2.key);
  }

  async function persist(): Promise<boolean> {
    setFormError(null);
    const e: Record<string, string> = {};
    if (dateError) e.expected_completion = dateError;
    st.stages.forEach((x, i) => !x.name.trim() && (e[`stages.${i}.name`] = "Give this stage a name."));
    setErrors(e);
    if (Object.keys(e).length) {
      const bad = st.stages.findIndex((x) => !x.name.trim());
      if (bad >= 0) setEditing(st.stages[bad].key);
      focusFirstError();
      return false;
    }
    const nul = (v: string) => v || null;
    const res = await run(() =>
      api<DraftOrder>(`/orders/${order.id}/draft/production`, {
        method: "PUT",
        body: {
          production_start: nul(d.production_start),
          first_fitting: nul(d.first_fitting),
          final_fitting: nul(d.final_fitting),
          expected_completion: nul(d.expected_completion),
          collection_date: nul(d.collection_date),
          stages: st.stages.map((x) => ({ name: x.name, status: x.status, expected_date: nul(x.expected_date), completed_at: nul(x.completed_at), visible: x.visible, note: nul(x.note) })),
        },
      }),
    );
    if (!res.ok) {
      if (res.error.code === "VALIDATION_ERROR") setErrors(res.error.fields);
      else setFormError(res.error.message);
      return false;
    }
    clear();
    setOrder(res.data);
    return true;
  }

  async function onContinue(e: FormEvent) {
    e.preventDefault();
    setBusy("continue");
    if (await persist()) router.push(continueTo(order.id, "pricing"));
    else setBusy(null);
  }

  async function saveAndExit() {
    setBusy("exit");
    if (!dateError && st.stages.every((x) => x.name.trim()) && !(await persist())) return setBusy(null);
    router.push("/overview");
  }

  function subtitle(x: StageDraft) {
    if (x.status === "skipped") return x.note || "Skipped — not shown to the customer";
    if (x.status === "completed") return `Done ${formatDate(x.completed_at || today(), { day: "numeric", month: "short" })}${x.expected_date ? ` · expected ${formatDate(x.expected_date, { day: "numeric", month: "short" })}` : ""}`;
    if (x.status === "on_hold") return x.note || "On hold";
    return x.expected_date ? `Expected ${formatDate(x.expected_date)}` : "No date yet";
  }

  return (
    <FlowShell
      step={5}
      width={684}
      workspaceName={workspaceName}
      save={save}
      onSaveAndExit={saveAndExit}
      exiting={busy === "exit"}
      hasErrors={Object.values(errors).some(Boolean)}
      title="Plan the production."
      lead={`Set key dates and the stages ${name} will follow. Skip what doesn’t apply.`}
    >
      <form className={s.stack} onSubmit={onContinue} noValidate>
        {formError && <Alert title="We couldn’t save the production plan">{formError}</Alert>}

        <section className={s.card} aria-labelledby="dates-title">
          <p id="dates-title" className={s.garmentName}>
            Key dates <span className={s.caption}>Order date: {formatDate(p.order_date)} (automatic)</span>
          </p>
          <div className={s.dates}>
            <div className={s.span2}>
              <TextField type="date" label="Production start" value={d.production_start} onChange={(e) => setDate("production_start", e.target.value)} />
            </div>
            <div className={s.span2}>
              <TextField type="date" label="First fitting" value={d.first_fitting} onChange={(e) => setDate("first_fitting", e.target.value)} />
            </div>
            <div className={s.span2}>
              <TextField type="date" label="Final fitting (optional)" value={d.final_fitting} onChange={(e) => setDate("final_fitting", e.target.value)} />
            </div>
            <div className={`${s.span3} ${s.field}`}>
              <TextField type="date" label="Expected completion" value={d.expected_completion} onChange={(e) => setDate("expected_completion", e.target.value)} invalid={!!(dateError || errors.expected_completion)} errorId="completion-error" />
              <FieldError id="completion-error">{dateError || errors.expected_completion}</FieldError>
            </div>
            <div className={s.span3}>
              <TextField type="date" label="Collection / delivery" value={d.collection_date} onChange={(e) => setDate("collection_date", e.target.value)} />
            </div>
          </div>
          {fittingLate && <Notice tone="warning" title="A fitting is after the expected completion">That’s allowed, but check the dates are right.</Notice>}
        </section>

        <div className={s.sectionHead}>
          <h2 className={s.sectionTitle}>
            Production stages{" "}
            <span className={s.countBadge}>
              {active} active{skipped ? ` · ${skipped} skipped` : ""}
            </span>
          </h2>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            {d.production_start && d.expected_completion && !dateError && (
              <Button type="button" variant="ghost" size="sm" onClick={() => update((prev) => ({ ...prev, stages: suggestDates(prev.stages, d.production_start, d.expected_completion) }))}>
                Suggest stage dates
              </Button>
            )}
            <span className={s.caption}>Template: Standard ({DEFAULT_STAGES.length} stages)</span>
          </div>
        </div>

        <ol className={s.stack} style={{ listStyle: "none", margin: 0, padding: 0, gap: 10 }}>
          {st.stages.map((x, i) =>
            editing === x.key ? (
              <li key={x.key} className={s.stageEdit}>
                <div className={s.field}>
                  <TextField label="Stage name" value={x.name} maxLength={80} autoFocus onChange={(e) => (setStage(x.key, { name: e.target.value }), setErrors((er) => ({ ...er, [`stages.${i}.name`]: "" })))} invalid={!!errors[`stages.${i}.name`]} errorId={`stage-${i}-err`} />
                  <FieldError id={`stage-${i}-err`}>{errors[`stages.${i}.name`]}</FieldError>
                </div>
                <TextField type="date" label="Expected" value={x.expected_date} onChange={(e) => setStage(x.key, { expected_date: e.target.value })} />
                <div>
                  <Button type="button" size="sm" onClick={() => (x.name.trim() ? setEditing(null) : setErrors((er) => ({ ...er, [`stages.${i}.name`]: "Give this stage a name." })))}>
                    Done
                  </Button>
                </div>
              </li>
            ) : (
              <li key={x.key} className={`${s.stage} ${x.status === "skipped" ? s.stageSkipped : ""}`}>
                <span className={s.stageIcon} data-status={x.status} aria-hidden="true">
                  {x.status === "completed" ? "✓" : ""}
                </span>
                <span className={s.stageText}>
                  <span className={s.stageName}>{x.name}</span>
                  <span className={s.caption}>{subtitle(x)}</span>
                </span>
                <Badge tone={STAGE_STATUS[x.status].tone}>{STAGE_STATUS[x.status].label}</Badge>
                <button type="button" className={s.eye} aria-pressed={x.visible} aria-label={x.visible ? `${x.name}: visible to ${name}. Hide` : `${x.name}: hidden from ${name}. Show`} onClick={() => setStage(x.key, { visible: !x.visible })} disabled={x.status === "skipped"}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/eye.svg" alt="" width={18} height={18} />
                </button>
                <KebabMenu
                  label={`Actions for ${x.name}`}
                  items={[
                    { label: "Edit stage", onSelect: () => setEditing(x.key) },
                    { label: "Mark in progress", onSelect: () => setStage(x.key, { status: "in_progress", completed_at: "" }), disabled: x.status === "in_progress" },
                    { label: "Mark completed", onSelect: () => setStage(x.key, { status: "completed", completed_at: x.completed_at || today() }), disabled: x.status === "completed" },
                    { label: x.status === "on_hold" ? "Resume" : "Put on hold", onSelect: () => setStage(x.key, { status: x.status === "on_hold" ? "not_started" : "on_hold" }) },
                    x.status === "skipped"
                      ? { label: "Restore stage", onSelect: () => setStage(x.key, { status: "not_started", visible: true }) }
                      : { label: "Skip stage", onSelect: () => setStage(x.key, { status: "skipped", visible: false }) },
                    { label: x.visible ? "Hide from customer" : "Show to customer", onSelect: () => setStage(x.key, { visible: !x.visible }), disabled: x.status === "skipped" },
                    { label: "Move up", onSelect: () => move(x.key, -1), disabled: i === 0 },
                    { label: "Move down", onSelect: () => move(x.key, 1), disabled: i === st.stages.length - 1 },
                    { label: "Remove stage", onSelect: () => setConfirmRemove(x), danger: true },
                  ]}
                />
              </li>
            ),
          )}
        </ol>
        <button type="button" className={s.dashed} onClick={addStage}>
          + Add stage
        </button>

        <FlowActions>
          <ButtonLink href={stepHref(order.id, "designs")} variant="secondary">
            Back
          </ButtonLink>
          <Button loading={busy === "continue"} loadingLabel="Saving…" disabled={busy === "exit"}>
            Continue
          </Button>
        </FlowActions>
      </form>

      <Modal
        open={!!confirmRemove}
        onClose={() => setConfirmRemove(null)}
        icon="/icons/trash-danger.svg"
        tone="danger"
        title="Remove this stage?"
        actions={
          <>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                if (confirmRemove) update((prev) => ({ ...prev, stages: prev.stages.filter((x) => x.key !== confirmRemove.key) }));
                setConfirmRemove(null);
              }}
            >
              Remove stage
            </Button>
            <Button type="button" variant="secondary" onClick={() => setConfirmRemove(null)}>
              Keep it
            </Button>
          </>
        }
      >
        <p>“{confirmRemove?.name}” will be removed from this order’s timeline. To keep it for your records but hide it from {name}, skip it instead.</p>
      </Modal>
    </FlowShell>
  );
}
