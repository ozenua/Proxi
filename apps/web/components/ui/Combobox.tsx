"use client";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import sel from "./Select.module.css";
import s from "./Combobox.module.css";

type Props = {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
  /** Heading shown above the options, e.g. the chosen category. */
  group?: string;
  disabled?: boolean;
  disabledHint?: string;
  invalid?: boolean;
  errorId?: string;
  /** Offer "Use “…” as custom …" for values not in the list. */
  customNoun?: string;
};

/**
 * Editable combobox (Figma ORD-02 "Garment type"): type to filter, pick an
 * option, or keep your own text as a custom value. WAI-ARIA combobox with
 * list autocomplete.
 */
export function Combobox({ label, value, options, onChange, group, disabled, disabledHint, invalid, errorId, customNoun }: Props) {
  const id = useId();
  const listId = `${id}-list`;
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value);
  const [active, setActive] = useState(0);

  useEffect(() => {
    setQuery(value);
  }, [value]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) commit(query);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  });

  const q = query.trim().toLowerCase();
  const filtered = q && q !== value.toLowerCase() ? options.filter((o) => o.toLowerCase().includes(q)) : options;
  const showCustom = !!customNoun && !!query.trim() && !options.some((o) => o.toLowerCase() === q);
  const items = [...filtered.map((o) => ({ value: o, custom: false })), ...(showCustom ? [{ value: query.trim(), custom: true }] : [])];

  function commit(next: string) {
    setOpen(false);
    const exact = options.find((o) => o.toLowerCase() === next.trim().toLowerCase());
    const v = exact ?? next.trim();
    setQuery(v);
    if (v !== value) onChange(v);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) setOpen(true);
      else setActive((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      if (open && items[active]) {
        e.preventDefault();
        commit(items[active].value);
      }
    } else if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        setOpen(false);
        setQuery(value);
      }
    } else if (e.key === "Tab") {
      if (open) commit(query);
    }
  }

  return (
    <div ref={rootRef} className={sel.root}>
      <div className={[s.field, open && s.open, invalid && s.invalid, disabled && s.disabled].filter(Boolean).join(" ")}>
        <div className={s.control}>
          <input
            id={id}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls={listId}
            aria-activedescendant={open && items[active] ? `${id}-opt-${active}` : undefined}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? errorId : undefined}
            className={s.input}
            placeholder=" "
            value={query}
            disabled={disabled}
            autoComplete="off"
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={onKeyDown}
          />
          <label htmlFor={id} className={s.label}>
            {disabled && disabledHint ? disabledHint : label}
          </label>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/arrow-down.svg" alt="" width={20} height={20} className={s.chevron} />
      </div>

      {open && !disabled && items.length > 0 && (
        <ul id={listId} role="listbox" aria-label={label} className={sel.menu}>
          {group && (
            <li role="presentation" className={s.group}>
              {group}
            </li>
          )}
          {items.map((it, i) => (
            <li
              key={`${it.custom ? "custom:" : ""}${it.value}`}
              id={`${id}-opt-${i}`}
              role="option"
              aria-selected={!it.custom && it.value === value}
              className={[sel.option, i === active && sel.active, it.custom && s.custom].filter(Boolean).join(" ")}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => commit(it.value)}
            >
              <span>{it.custom ? `+ Use “${it.value}” as custom ${customNoun}` : it.value}</span>
              {!it.custom && it.value === value && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src="/icons/check-menu.svg" alt="" width={16} height={16} />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
