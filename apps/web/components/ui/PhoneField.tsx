"use client";
import { useId } from "react";
import { DIAL_CODES, type Phone } from "@/lib/orders";
import styles from "./PhoneField.module.css";

type Props = {
  label: string;
  value: { dial: string; number: string };
  onChange: (value: { dial: string; number: string }) => void;
  onBlur?: () => void;
  invalid?: boolean;
  errorId?: string;
  disabled?: boolean;
  name?: string;
};

/**
 * International phone input (Figma "Phone / …"): country code picker, divider,
 * then the number with a floating label. The picker is a native <select>
 * layered over the flag so it is keyboard and screen-reader friendly.
 */
export function PhoneField({ label, value, onChange, onBlur, invalid, errorId, disabled, name }: Props) {
  const id = useId();
  const country = DIAL_CODES.find((d) => d.dial === value.dial) ?? DIAL_CODES[0];
  return (
    <div className={[styles.field, invalid && styles.invalid, disabled && styles.disabled].filter(Boolean).join(" ")}>
      <div className={styles.country}>
        <Flag code={country.country} />
        <span className={styles.dial}>{country.dial}</span>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/arrow-down.svg" alt="" width={16} height={16} className={styles.chevron} />
        <select
          className={styles.select}
          value={country.dial}
          disabled={disabled}
          aria-label={`Country code for ${label.replace(/ \(optional\)$/, "").toLowerCase()}`}
          onChange={(e) => onChange({ ...value, dial: e.target.value })}
          onBlur={onBlur}
        >
          {DIAL_CODES.map((d) => (
            <option key={d.dial} value={d.dial}>
              {d.name} ({d.dial})
            </option>
          ))}
        </select>
      </div>
      <span className={styles.divider} aria-hidden="true" />
      <div className={styles.control}>
        <input
          id={id}
          name={name}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          placeholder=" "
          className={styles.input}
          value={value.number}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : undefined}
          onChange={(e) => onChange({ ...value, number: e.target.value })}
          onBlur={onBlur}
        />
        <label htmlFor={id} className={styles.label}>
          {label}
        </label>
      </div>
    </div>
  );
}

/** Small flag from the design (NG drawn as three bands); other countries show their ISO code. */
function Flag({ code }: { code: string }) {
  if (code === "NG") {
    return (
      <span className={styles.flag} aria-hidden="true">
        <span style={{ background: "#008751" }} />
        <span style={{ background: "#fff" }} />
        <span style={{ background: "#008751" }} />
      </span>
    );
  }
  return (
    <span className={styles.code} aria-hidden="true">
      {code}
    </span>
  );
}

export function emptyPhone(): { dial: string; number: string } {
  return { dial: DIAL_CODES[0].dial, number: "" };
}

export function toPhone(value: { dial: string; number: string }): Phone {
  return value.number.trim() ? value : null;
}
