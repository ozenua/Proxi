"use client";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { AuthShell } from "@/components/auth/AuthShell";
import { Alert } from "@/components/ui/Alert";
import { api, ApiError, type AuthResult } from "@/lib/api";
import type { SetupState } from "@/lib/setup";

export type Workspace = {
  user: AuthResult["user"];
  business: SetupState["business"] & { id: string; setup_status: AuthResult["business"]["setup_status"] };
};

const WorkspaceContext = createContext<Workspace | null>(null);

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error("useWorkspace must be used inside the dashboard");
  return ctx;
}

/**
 * Loads the signed-in designer and their workspace once for every dashboard
 * page. Signed-out → /login; setup not yet completed or skipped → /setup.
 */
export function DashboardProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api<AuthResult>("/auth/me"), api<SetupState>("/workspace/setup")])
      .then(([me, setup]) => {
        if (me.business.setup_status === "pending") return router.replace("/setup");
        setWorkspace({ user: me.user, business: { ...setup.business, id: me.business.id, setup_status: me.business.setup_status } });
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
        else setError(err instanceof ApiError ? err.message : "Something went wrong.");
      });
  }, [router]);

  if (error) {
    return (
      <AuthShell>
        <Alert title="We couldn’t load your workspace">{error}</Alert>
      </AuthShell>
    );
  }
  if (!workspace) return null;
  return <WorkspaceContext.Provider value={workspace}>{children}</WorkspaceContext.Provider>;
}
