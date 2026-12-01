"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthShell } from "@/components/auth/AuthShell";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { ApiError } from "@/lib/api";
import { SETUP_STEPS } from "@/lib/setup";
import { useSetup } from "./SetupProvider";
import styles from "./intro.module.css";

/** "Complete setup" landing shown right after sign-up (Figma 23:551). */
export function SetupIntro() {
  const router = useRouter();
  const { setup, finish } = useSetup();
  const [confirmSkip, setConfirmSkip] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const [skipError, setSkipError] = useState<string | null>(null);
  const returning = setup.status !== "pending";

  async function skip() {
    setSkipping(true);
    setSkipError(null);
    try {
      await finish("skipped");
      router.replace("/workspace");
    } catch (err) {
      setSkipping(false);
      setSkipError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    }
  }

  return (
    <AuthShell>
      <h1 className={styles.heading}>
        {returning ? "Finish setting up," : "Account Created,"} <span className={styles.muted}>Just a few more things left</span>
      </h1>
      <ol className={styles.steps}>
        {SETUP_STEPS.map((step) => {
          const done = step.key !== "ready" && setup.steps[step.key];
          return (
            <li key={step.key} className={styles.step}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={done ? "/icons/step-done.svg" : "/icons/step-upcoming.svg"} alt="" width={20} height={20} />
              <span className={styles.text}>
                <span className={styles.title}>
                  {step.title}
                  {done && <span className="visually-hidden">, completed</span>}
                </span>
                <span className={styles.description}>{step.description}</span>
              </span>
            </li>
          );
        })}
      </ol>
      <p className={styles.note}>These are recommended setup steps, not additional signup requirements.</p>
      <div className={styles.actions}>
        <ButtonLink href="/setup/business" className={styles.primary}>
          Begin setup
        </ButtonLink>
        <Button type="button" variant="ghost" onClick={() => setConfirmSkip(true)}>
          Skip setup
        </Button>
      </div>

      <Modal
        open={confirmSkip}
        onClose={() => !skipping && setConfirmSkip(false)}
        icon="/icons/info-circle.svg"
        title="Skip setup for now?"
        actions={
          <>
            <ButtonLink href="/setup/business">Continue setup</ButtonLink>
            <Button type="button" variant="secondary" onClick={skip} loading={skipping} loadingLabel="Skipping…">
              Skip to dashboard
            </Button>
          </>
        }
      >
        <p>Your workspace works without it. Your logo and business details make the customer portal look like you — finish anytime in Settings.</p>
        {skipError && (
          <p role="alert" className={styles.error}>
            {skipError}
          </p>
        )}
      </Modal>
    </AuthShell>
  );
}
