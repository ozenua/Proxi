"use client";
import { useParams, usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { AuthShell } from "@/components/auth/AuthShell";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import type { SaveState } from "@/components/order-flow/FlowShell";
import { api, ApiError, NETWORK_ERROR, type AuthResult } from "@/lib/api";
import type { DraftOrder } from "@/lib/order-flow";
import type { SetupState } from "@/lib/setup";

type SaveResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

type Ctx = {
  order: DraftOrder;
  setOrder: (order: DraftOrder) => void;
  workspaceName: string;
  /** Workspace default currency (Settings → preferences). */
  currency: string;
  save: SaveState;
  setSave: (s: SaveState) => void;
  /** Runs a save, tracking autosave state; network failures become "offline". */
  run: <T>(fn: () => Promise<T>) => Promise<SaveResult<T>>;
  exit: () => void;
};

const DraftContext = createContext<Ctx | null>(null);

export function useDraft() {
  const ctx = useContext(DraftContext);
  if (!ctx) throw new Error("useDraft must be used inside an order");
  return ctx;
}

/** Loads the draft once for all order-creation steps (they share this layout). */
export function OrderDraftProvider({ children }: { children: ReactNode }) {
  const { id } = useParams<{ id: string }>();
  const pathname = usePathname();
  const router = useRouter();
  const [order, setOrder] = useState<DraftOrder | null>(null);
  const [workspace, setWorkspace] = useState<{ name: string; currency: string } | null>(null);
  const [save, setSave] = useState<SaveState>("idle");
  const [error, setError] = useState<string | null>(null);
  const onPublishedPage = pathname.endsWith("/published");

  useEffect(() => {
    if (onPublishedPage) return;
    let cancelled = false;
    Promise.all([api<DraftOrder>(`/orders/${id}/draft`), api<SetupState>("/workspace/setup"), api<AuthResult>("/auth/me")])
      .then(([draft, setup, me]) => {
        if (cancelled) return;
        setOrder(draft);
        setWorkspace({ name: setup.business.display_name || me.business.name, currency: setup.business.currency });
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) return router.replace("/login");
        if (err instanceof ApiError && err.status === 409) return router.replace(`/orders/${id}/published`);
        setError(err instanceof ApiError && err.status === 404 ? "This order doesn’t exist or was deleted." : err instanceof ApiError ? err.message : "Something went wrong.");
      });
    return () => {
      cancelled = true;
    };
  }, [id, router, onPublishedPage]);

  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<SaveResult<T>> => {
    setSave("saving");
    try {
      const data = await fn();
      setSave("saved");
      return { ok: true, data };
    } catch (err) {
      const e = err instanceof ApiError ? err : new ApiError(0, "INTERNAL_ERROR", "Something went wrong.");
      setSave(e.code === NETWORK_ERROR ? "offline" : "error");
      return { ok: false, error: e };
    }
  }, []);

  const exit = useCallback(() => router.push("/overview"), [router]);

  if (onPublishedPage) return <>{children}</>;
  if (error) {
    return (
      <AuthShell>
        <Alert title="We couldn’t open this order">{error}</Alert>
        <div>
          <Button type="button" variant="secondary" onClick={() => router.push("/overview")}>
            Back to overview
          </Button>
        </div>
      </AuthShell>
    );
  }
  if (!order || !workspace) return null;

  return (
    <DraftContext.Provider value={{ order, setOrder, workspaceName: workspace.name, currency: workspace.currency, save, setSave, run, exit }}>
      {children}
    </DraftContext.Provider>
  );
}
