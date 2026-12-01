"use client";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { SETUP_STEPS } from "@/lib/setup";
import { useSetup } from "../SetupProvider";
import styles from "./setup.module.css";

type Status = "done" | "current" | "upcoming";

const ICONS: Record<Status, string> = {
  done: "/icons/step-done.svg",
  current: "/icons/step-current.svg",
  upcoming: "/icons/step-upcoming.svg",
};
const STATUS_TEXT: Record<Status, string> = { done: "completed", current: "current step", upcoming: "not started" };

/** Sidebar + panel frame shared by every "Complete setup" step (Figma "Sidebar" / "Panel"). */
export function SetupShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { setup } = useSetup();
  const onReady = pathname === "/setup/done";
  const currentIndex = SETUP_STEPS.findIndex((s) => s.href === pathname);

  const statusOf = (i: number): Status => {
    const step = SETUP_STEPS[i];
    if (onReady) return "done";
    if (i === currentIndex) return "current";
    if (step.key !== "ready" && setup.steps[step.key]) return "done";
    return "upcoming";
  };

  return (
    <div className={styles.page}>
      <aside className={styles.sidebar}>
        <p className={styles.logo}>Proxi</p>
        <p className={styles.sidebarTitle}>Complete setup</p>
        <ol className={styles.steps} aria-label="Setup steps">
          {SETUP_STEPS.map((step, i) => {
            const status = statusOf(i);
            return (
              <li key={step.key} className={`${styles.step} ${styles[status]}`} aria-current={status === "current" ? "step" : undefined}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={ICONS[status]} alt="" width={20} height={20} className={styles.stepIcon} />
                <span className={styles.stepText}>
                  <span className={styles.stepTitle}>
                    {step.title}
                    <span className="visually-hidden">, {STATUS_TEXT[status]}</span>
                  </span>
                  <span className={styles.stepDescription}>{step.description}</span>
                </span>
              </li>
            );
          })}
        </ol>
        {currentIndex >= 0 && (
          <p className={styles.mobileProgress} aria-hidden="true">
            Step {currentIndex + 1} of {SETUP_STEPS.length}
          </p>
        )}
      </aside>
      <main className={styles.panel}>
        <div className={styles.form}>{children}</div>
      </main>
    </div>
  );
}
