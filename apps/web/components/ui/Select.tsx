"use client";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import styles from "./Select.module.css";

export type SelectOption = { value: string; label: string };

type Props = {
  label: string;
  value: string | null;
  options: SelectOption[];
  onChange: (value: string) => void;
  invalid?: boolean;
  errorId?: string;
  disabled?: boolean;
};

/**
 * Pill dropdown with a floating label and a listbox menu (Figma
 * "Input / Business category" + "Menu"). Follows the WAI-ARIA
 * select-only combobox pattern: focus stays on the trigger and the
 * highlighted option is announced via aria-activedescendant.
 */
export function Select({ label, value, options, onChange, invalid, errorId, disabled }: Props) {
  const id = useId();
  const listId = `${id}-list`;
  const labelId = `${id}-label`;
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const selectedIndex = options.findIndex((o) => o.value === value);
  const [active, setActive] = useState(Math.max(0, selectedIndex));
  const typeahead = useRef({ text: "", at: 0 });

  const selected = selectedIndex >= 0 ? options[selectedIndex] : null;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => {
    if (open) listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  function openMenu() {
    setActive(Math.max(0, selectedIndex));
    setOpen(true);
  }

  function choose(index: number) {
    const option = options[index];
    if (option) onChange(option.value);
    setOpen(false);
  }

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    const last = options.length - 1;
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        if (!open) openMenu();
        else setActive((i) => Math.min(last, i + 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        if (!open) openMenu();
        else setActive((i) => Math.max(0, i - 1));
        break;
      case "Home":
        if (open) {
          e.preventDefault();
          setActive(0);
        }
        break;
      case "End":
        if (open) {
          e.preventDefault();
          setActive(last);
        }
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        if (open) choose(active);
        else openMenu();
        break;
      case "Escape":
        if (open) {
          e.preventDefault();
          setOpen(false);
        }
        break;
      case "Tab":
        if (open) choose(active);
        break;
      default:
        if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
          const now = Date.now();
          const t = typeahead.current;
          t.text = now - t.at > 600 ? e.key.toLowerCase() : t.text + e.key.toLowerCase();
          t.at = now;
          const match = options.findIndex((o) => o.label.toLowerCase().startsWith(t.text));
          if (match >= 0) {
            if (!open) setOpen(true);
            setActive(match);
          }
        }
    }
  }

  return (
    <div ref={rootRef} className={styles.root}>
      <button
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-labelledby={selected ? `${labelId} ${id}-value` : labelId}
        aria-activedescendant={open ? `${id}-opt-${active}` : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? errorId : undefined}
        disabled={disabled}
        className={[styles.trigger, open && styles.open, invalid && styles.invalid, selected && styles.filled].filter(Boolean).join(" ")}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onKeyDown}
      >
        <span className={styles.text}>
          <span id={labelId} className={styles.label}>
            {label}
          </span>
          {selected && (
            <span id={`${id}-value`} className={styles.value}>
              {selected.label}
            </span>
          )}
        </span>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/arrow-down.svg" alt="" width={20} height={20} className={styles.chevron} />
      </button>

      {open && (
        <ul ref={listRef} id={listId} role="listbox" aria-labelledby={labelId} className={styles.menu} tabIndex={-1}>
          {options.map((o, i) => (
            <li
              key={o.value}
              id={`${id}-opt-${i}`}
              data-index={i}
              role="option"
              aria-selected={o.value === value}
              className={[styles.option, i === active && styles.active].filter(Boolean).join(" ")}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(i)}
            >
              <span>{o.label}</span>
              {o.value === value && (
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
