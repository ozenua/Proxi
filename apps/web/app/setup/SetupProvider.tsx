"use client";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { AuthShell } from "@/components/auth/AuthShell";
import { api, ApiError } from "@/lib/api";
import type { SetupState } from "@/lib/setup";

type Ctx = {
  setup: SetupState;
  /** Replace local state with the server's response after a save. */
  update: (next: SetupState) => void;
  /** Leave setup and go to the workspace. */
  finish: (outcome: "completed" | "skipped") => Promise<void>;
};

const SetupContext = createContext<Ctx | null>(null);

export function useSetup() {
  const ctx = useContext(SetupContext);
  if (!ctx) throw new Error("useSetup must be used inside <SetupProvider>");
  return ctx;
}

/** Loads the designer's setup state once for all "Complete setup" screens. */
export function SetupProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [setup, setSetup] = useState<SetupState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    api<SetupState>("/workspace/setup")
      .then(setSetup)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
        else setError(err instanceof ApiError ? err.message : "Something went wrong.");
      });
  }, [router]);

  useEffect(load, [load]);

  const finish = useCallback(
    async (outcome: "completed" | "skipped") => {
      const next = await api<SetupState>("/workspace/setup/finish", { body: { outcome } });
      setSetup(next);
    },
    [],
  );

  if (error) {
    return (
      <AuthShell>
        <Alert title="We couldn’t load your setup">{error}</Alert>
        <div>
          <Button type="button" variant="secondary" onClick={load}>
            Try again
          </Button>
        </div>
      </AuthShell>
    );
  }
  if (!setup) return null;

  return <SetupContext.Provider value={{ setup, update: setSetup, finish }}>{children}</SetupContext.Provider>;
}
