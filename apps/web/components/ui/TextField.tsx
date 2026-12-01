"use client";
import { forwardRef, useId, useState, type InputHTMLAttributes, type ReactNode } from "react";
import styles from "./TextField.module.css";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "placeholder"> & {
  label: string;
  invalid?: boolean;
  /** id of the element describing the error, for aria-describedby. */
  errorId?: string;
  /** Path to a 24px icon shown before the field. */
  leadingIcon?: string;
  /** Adds a show/hide toggle for password fields. */
  revealable?: boolean;
  /** Extra controls at the end of the pill (e.g. colour swatches). */
  trailing?: ReactNode;
};

/** Pill text field with a floating label (Figma "Input / …" component). */
export const TextField = forwardRef<HTMLInputElement, Props>(function TextField(
  { label, invalid, errorId, leadingIcon, revealable, trailing, disabled, type = "text", id, className, "aria-describedby": describedBy, ...rest },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const [revealed, setRevealed] = useState(false);
  const effectiveType = revealable ? (revealed ? "text" : "password") : type;

  return (
    <div
      className={[styles.field, invalid && styles.invalid, disabled && styles.disabled, className].filter(Boolean).join(" ")}
      onMouseDown={(e) => {
        // Clicking anywhere on the pill focuses the input.
        if (e.target === e.currentTarget) {
          e.preventDefault();
          document.getElementById(inputId)?.focus();
        }
      }}
    >
      {leadingIcon && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={leadingIcon} alt="" width={24} height={24} className={styles.leading} />
      )}
      <div className={styles.control}>
        <input
          ref={ref}
          id={inputId}
          type={effectiveType}
          placeholder=" "
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-describedby={[invalid && errorId, describedBy].filter(Boolean).join(" ") || undefined}
          className={styles.input}
          {...rest}
        />
        <label htmlFor={inputId} className={styles.label}>
          {label}
        </label>
      </div>
      {trailing}
      {revealable && (
        <button
          type="button"
          className={styles.trailing}
          onClick={() => setRevealed((v) => !v)}
          aria-pressed={revealed}
          aria-label={revealed ? "Hide password" : "Show password"}
          aria-controls={inputId}
          disabled={disabled}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={disabled ? "/icons/eye-disabled.svg" : "/icons/eye.svg"} alt="" width={20} height={20} />
        </button>
      )}
    </div>
  );
});
