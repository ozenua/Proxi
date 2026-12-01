"use client";
import { useId } from "react";
import styles from "./Toggle.module.css";

type Props = { checked: boolean; onChange: (checked: boolean) => void; label: string; disabled?: boolean };

/** Switch with a visible label (Figma "Toggle"). */
export function Toggle({ checked, onChange, label, disabled }: Props) {
  const id = useId();
  return (
    <div className={styles.row}>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        className={styles.switch}
        onClick={() => onChange(!checked)}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={checked ? "/icons/toggle-on.svg" : "/icons/toggle-off.svg"} alt="" width={40} height={25} />
      </button>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
    </div>
  );
}
