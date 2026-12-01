import Link from "next/link";
import type { ButtonHTMLAttributes, ComponentProps } from "react";
import styles from "./Button.module.css";

type Variant = "primary" | "secondary" | "ghost";

export function buttonClass(variant: Variant = "primary", extra?: string) {
  return [styles.button, styles[variant], extra].filter(Boolean).join(" ");
}

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  loading?: boolean;
  /** Label shown while loading, e.g. "Creating workspace…". */
  loadingLabel?: string;
  block?: boolean;
};

export function Button({ variant = "primary", loading, loadingLabel, block, className, children, disabled, ...rest }: Props) {
  return (
    <button
      type="submit"
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClass(variant, [loading && styles.loading, block && styles.block, className].filter(Boolean).join(" "))}
    >
      {loading && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src="/icons/spinner.svg" alt="" width={18} height={17.9432} className={styles.spinner} />
      )}
      {loading && loadingLabel ? loadingLabel : children}
    </button>
  );
}

export function ButtonLink({ variant = "primary", className, ...rest }: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link {...rest} className={buttonClass(variant, className)} />;
}
