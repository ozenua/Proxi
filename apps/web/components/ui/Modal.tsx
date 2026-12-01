"use client";
import { useEffect, useId, useRef, type ReactNode } from "react";
import styles from "./Modal.module.css";

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  icon?: string;
  /** "danger" tints the icon circle red (destructive confirmations). */
  tone?: "neutral" | "danger";
  children: ReactNode;
  actions: ReactNode;
};

/**
 * Confirmation dialog (Figma "Modal"). Uses the native <dialog> so focus is
 * trapped, Escape closes it and the rest of the page is inert.
 */
export function Modal({ open, onClose, title, icon, tone = "neutral", children, actions }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const bodyId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        // Click on the backdrop (outside the panel) closes.
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={styles.panel}>
        {icon && (
          <div className={[styles.icon, tone === "danger" && styles.danger].filter(Boolean).join(" ")}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={icon} alt="" width={24} height={24} />
          </div>
        )}
        <div className={styles.text}>
          <h2 id={titleId} className={styles.title}>
            {title}
          </h2>
          <div id={bodyId} className={styles.body}>
            {children}
          </div>
        </div>
        <div className={styles.actions}>{actions}</div>
      </div>
    </dialog>
  );
}
