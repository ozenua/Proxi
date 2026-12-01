"use client";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import s from "./Controls.module.css";

/** − / + quantity stepper, keyboard editable (Figma ORD-02 "Quantity"). */
export function Stepper({ label, value, onChange, min = 1, max = 999, disabled }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; disabled?: boolean }) {
  const id = useId();
  const clamp = (v: number) => Math.min(max, Math.max(min, Number.isFinite(v) ? Math.round(v) : min));
  return (
    <div className={s.stepper}>
      <button type="button" className={s.stepBtn} onClick={() => onChange(clamp(value - 1))} disabled={disabled || value <= min} aria-label={`Decrease ${label.toLowerCase()}`}>
        −
      </button>
      <div className={s.stepValue}>
        <label htmlFor={id} className={s.stepLabel}>
          {label}
        </label>
        <input
          id={id}
          className={s.stepInput}
          inputMode="numeric"
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(clamp(Number(e.target.value.replace(/\D/g, "")) || min))}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp") (e.preventDefault(), onChange(clamp(value + 1)));
            if (e.key === "ArrowDown") (e.preventDefault(), onChange(clamp(value - 1)));
          }}
        />
      </div>
      <button type="button" className={s.stepBtn} onClick={() => onChange(clamp(value + 1))} disabled={disabled || value >= max} aria-label={`Increase ${label.toLowerCase()}`}>
        +
      </button>
    </div>
  );
}

export type Choice = { value: string; title: string; body?: ReactNode; disabled?: boolean };

/** Single-select option cards (Figma "Choice card"), a real radio group. */
export function ChoiceCards({ name, label, choices, value, onChange, columns = 1, children }: { name: string; label: string; choices: Choice[]; value: string | null; onChange: (v: string) => void; columns?: 1 | 2; children?: (value: string) => ReactNode }) {
  return (
    <fieldset className={s.choiceGroup} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      <legend className="visually-hidden">{label}</legend>
      {choices.map((c) => {
        const selected = value === c.value;
        return (
          <div key={c.value} className={s.choiceWrap}>
            <label className={[s.choice, selected && s.choiceSelected, c.disabled && s.choiceDisabled].filter(Boolean).join(" ")}>
              <input type="radio" name={name} value={c.value} checked={selected} disabled={c.disabled} onChange={() => onChange(c.value)} className={s.radio} />
              <span className={s.radioDot} aria-hidden="true" />
              <span className={s.choiceText}>
                <span className={s.choiceTitle}>{c.title}</span>
                {c.body && <span className={s.choiceBody}>{c.body}</span>}
              </span>
            </label>
            {selected && children?.(c.value)}
          </div>
        );
      })}
    </fieldset>
  );
}

/** Two- or three-way segmented toggle (in/cm, visibility). */
export function Segmented<T extends string>({ label, options, value, onChange, size = "md" }: { label: string; options: Array<{ value: T; label: ReactNode }>; value: T; onChange: (v: T) => void; size?: "sm" | "md" }) {
  return (
    <div role="radiogroup" aria-label={label} className={`${s.segmented} ${size === "sm" ? s.segSm : ""}`}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={`${s.segment} ${value === o.value ? s.segOn : ""}`} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export type MenuItem = { label: string; onSelect: () => void; danger?: boolean; disabled?: boolean };

/** "⋯" overflow menu (Figma production stage menu). */
export function KebabMenu({ label, items }: { label: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDown);
    ref.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.focus();
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, active]);

  const enabled = items.map((it, i) => (it.disabled ? -1 : i)).filter((i) => i >= 0);
  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape") (setOpen(false), button.current?.focus());
    if (e.key === "ArrowDown") (e.preventDefault(), setActive((a) => enabled[(enabled.indexOf(a) + 1) % enabled.length]));
    if (e.key === "ArrowUp") (e.preventDefault(), setActive((a) => enabled[(enabled.indexOf(a) - 1 + enabled.length) % enabled.length]));
    if (e.key === "Tab") setOpen(false);
  }

  return (
    <div ref={ref} className={s.kebabWrap} onKeyDown={onKey}>
      <button
        ref={button}
        type="button"
        className={s.kebab}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          setActive(enabled[0] ?? 0);
          setOpen((v) => !v);
        }}
      >
        <span aria-hidden="true">•••</span>
      </button>
      {open && (
        <div id={id} role="menu" className={s.menu}>
          {items.map((it, i) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              data-index={i}
              tabIndex={i === active ? 0 : -1}
              disabled={it.disabled}
              className={`${s.menuItem} ${it.danger ? s.menuDanger : ""}`}
              onClick={() => {
                setOpen(false);
                button.current?.focus();
                it.onSelect();
              }}
            >
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Inline notice: warning (amber), info (blue), success (green). */
export function Notice({ tone = "warning", title, children, actions }: { tone?: "warning" | "info" | "success"; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className={`${s.notice} ${s[tone]}`} role={tone === "warning" ? "status" : undefined}>
      <span className={s.noticeIcon} aria-hidden="true">
        {tone === "success" ? "✓" : "!"}
      </span>
      <div className={s.noticeText}>
        <p className={s.noticeTitle}>{title}</p>
        {children && <div className={s.noticeBody}>{children}</div>}
        {actions && <div className={s.noticeActions}>{actions}</div>}
      </div>
    </div>
  );
}
