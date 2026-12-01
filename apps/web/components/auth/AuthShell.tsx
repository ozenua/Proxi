import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./AuthShell.module.css";

export { styles as authStyles };

export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <main className={styles.main}>
      <div className={styles.content}>{children}</div>
    </main>
  );
}

/** Two-tone heading: "Welcome back" + muted " to Proxi". */
export function AuthHeading({ children, muted, id }: { children: ReactNode; muted?: ReactNode; id?: string }) {
  return (
    <h1 className={styles.heading} id={id} tabIndex={-1}>
      {children}
      {muted && <span className={styles.headingMuted}> {muted}</span>}
    </h1>
  );
}

export function TextLink({ prefix, href, onClick, children }: { prefix?: string; href?: string; onClick?: () => void; children: ReactNode }) {
  return (
    <p className={styles.caption}>
      {prefix && <>{prefix} </>}
      {href ? (
        <Link href={href} className={styles.link}>
          {children}
        </Link>
      ) : (
        <button type="button" className={styles.link} onClick={onClick}>
          {children}
        </button>
      )}
    </p>
  );
}

export function FieldError({ id, children }: { id: string; children?: ReactNode }) {
  if (!children) return null;
  return (
    <p id={id} className={styles.error} role="alert">
      {children}
    </p>
  );
}
