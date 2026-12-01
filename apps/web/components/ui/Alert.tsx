"use client";
import { useEffect, useRef, type ReactNode } from "react";
import styles from "./Alert.module.css";

export function Alert({ title, children }: { title: string; children?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // Make sure the user sees it, even when they triggered it far down a long form.
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [title]);
  return (
    <div ref={ref} className={[styles.alert, styles.danger].join(" ")} role="alert">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/warning-2.svg" alt="" width={20} height={20} className={styles.icon} />
      <div className={styles.text}>
        <p className={styles.title}>{title}</p>
        {children && <p className={styles.body}>{children}</p>}
      </div>
    </div>
  );
}
