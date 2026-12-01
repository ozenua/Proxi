"use client";
import { useId, type TextareaHTMLAttributes } from "react";
import styles from "./TextArea.module.css";

type Props = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "placeholder"> & {
  label: string;
  invalid?: boolean;
  errorId?: string;
};

/** Multi-line field with a floating label (Figma "Textarea / Description"). */
export function TextArea({ label, invalid, errorId, id, className, ...rest }: Props) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <div className={[styles.field, invalid && styles.invalid, className].filter(Boolean).join(" ")}>
      <textarea
        id={inputId}
        placeholder=" "
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? errorId : undefined}
        className={styles.input}
        {...rest}
      />
      <label htmlFor={inputId} className={styles.label}>
        {label}
      </label>
    </div>
  );
}
