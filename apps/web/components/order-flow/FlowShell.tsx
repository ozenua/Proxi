"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { FLOW_STEPS } from "@/lib/order-flow";
import s from "./flow.module.css";

export type SaveState = "idle" | "pending" | "saving" | "saved" | "offline" | "error";

type Props = {
  /** 1-based step number (1 = Customer … 7 = Review). */
  step: number;
  workspaceName: string;
  title: ReactNode;
  lead?: ReactNode;
  save: SaveState;
  savedLabel?: string;
  onSaveAndExit: () => void;
  exiting?: boolean;
  /** Turns the current progress segment red (unresolved validation). */
  hasErrors?: boolean;
  /** Column width from the step's Figma frame (560 – 880px). */
  width?: number;
  children: ReactNode;
};

/**
 * Focused order-creation frame (Figma ORD-01 … ORD-07): workspace identity,
 * autosave status, 7-step progress, heading, then the step's content.
 */
export function FlowShell({ step, workspaceName, title, lead, save, savedLabel, onSaveAndExit, exiting, hasErrors, width = 640, children }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [step]);
  const current = FLOW_STEPS[step - 1];
  const next = FLOW_STEPS[step];

  return (
    <div className={s.page}>
      <header className={s.topBar}>
        <div className={s.workspace}>
          <span className={s.logo}>Proxi</span>
          <span className={s.rule} aria-hidden="true" />
          <span className={s.workspaceName}>{workspaceName}</span>
        </div>
        <div className={s.right}>
          <div className={s.autosave} aria-live="polite">
            <Badge>Draft</Badge>
            <SaveText state={save} savedLabel={savedLabel} />
          </div>
          <Button type="button" variant="secondary" size="sm" onClick={onSaveAndExit} loading={exiting} loadingLabel="Saving…">
            Save and exit
          </Button>
        </div>
      </header>

      <div className={s.progress} style={{ maxWidth: width }}>
        <div className={s.progressLabels}>
          <span className={s.progressCurrent}>
            Step {step} of {FLOW_STEPS.length} · {current.label}
          </span>
          <span className={s.progressNext}>{next ? `Next: ${next.label}` : "Last step"}</span>
        </div>
        <div
          className={s.bars}
          role="progressbar"
          aria-label="Order setup progress"
          aria-valuemin={1}
          aria-valuemax={FLOW_STEPS.length}
          aria-valuenow={step}
          aria-valuetext={`Step ${step} of ${FLOW_STEPS.length}: ${current.label}${hasErrors ? ", needs attention" : ""}`}
        >
          {FLOW_STEPS.map((_, i) => (
            <span key={i} className={i < step - 1 ? s.barDone : i === step - 1 ? (hasErrors ? s.barError : s.barCurrent) : s.bar} />
          ))}
        </div>
      </div>

      <div className={s.content} style={{ maxWidth: width }}>
        <div className={s.header}>
          <h1 ref={heading} tabIndex={-1} className={s.title}>
            {title}
          </h1>
          {lead && <p className={s.lead}>{lead}</p>}
        </div>
        {children}
      </div>
    </div>
  );
}

function SaveText({ state, savedLabel }: { state: SaveState; savedLabel?: string }) {
  if (state === "offline") return <span className={s.offline}>Offline · kept on this device</span>;
  if (state === "error") return <span className={s.offline}>Not saved</span>;
  if (state === "saving" || state === "pending") return <span className={s.saveText}>Saving…</span>;
  if (state === "saved") return <span className={s.saveText}>Saved just now</span>;
  return <span className={s.saveText}>{savedLabel ?? "Saved"}</span>;
}

/** Back / primary action row used at the bottom of every step. */
export function FlowActions({ children }: { children: ReactNode }) {
  return <div className={s.actions}>{children}</div>;
}
