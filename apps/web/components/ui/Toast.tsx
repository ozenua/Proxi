"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import s from "./Toast.module.css";

type Toast = { id: number; message: string };
const ToastContext = createContext<(message: string) => void>(() => undefined);

const SHOW_MS = 4000;

/**
 * Success toasts (Figma mobile patterns). One at a time, bottom-centre,
 * announced politely to screen readers. Errors stay inline next to the
 * thing that failed, so they are never only in a toast.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((message: string) => {
    if (timer.current) clearTimeout(timer.current);
    setToast({ id: Date.now(), message });
    timer.current = setTimeout(() => setToast(null), SHOW_MS);
  }, []);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className={s.region} role="status" aria-live="polite">
        {toast && (
          <div key={toast.id} className={s.toast}>
            <span className={s.tick} aria-hidden="true" />
            {toast.message}
            <button type="button" className={s.close} aria-label="Dismiss" onClick={() => setToast(null)}>
              ×
            </button>
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
