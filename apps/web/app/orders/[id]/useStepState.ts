"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useDraft } from "./OrderDraftProvider";

/**
 * Local state for one step, mirrored to sessionStorage as the designer
 * types so Back, reloads and failed saves never lose input (ORD notes:
 * "Back navigation always preserves entered data"). Cleared after a
 * successful save.
 */
export function useStepState<T>(slug: string, initial: () => T) {
  const { order, setSave } = useDraft();
  const key = `proxi.order.${order.id}.${slug}`;
  const [state, setState] = useState<T>(() => {
    if (typeof window !== "undefined") {
      const saved = sessionStorage.getItem(key);
      if (saved) {
        try {
          return JSON.parse(saved) as T;
        } catch {
          /* ignore */
        }
      }
    }
    return initial();
  });
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const update = useCallback((next: T | ((prev: T) => T)) => {
    dirty.current = true;
    setState(next);
  }, []);

  // Side effects live here, not in the state updater (React forbids
  // updating another component while rendering this one).
  useEffect(() => {
    if (!dirty.current) return;
    setSave("pending");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      sessionStorage.setItem(key, JSON.stringify(state));
      setSave("saved");
    }, 400);
  }, [state, key, setSave]);

  const clear = useCallback(() => {
    clearTimeout(timer.current);
    sessionStorage.removeItem(key);
    dirty.current = false;
  }, [key]);

  useEffect(() => () => clearTimeout(timer.current), []);

  return [state, update, clear] as const;
}

export function focusFirstError() {
  requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid="true"]')?.focus());
}

/**
 * Where Continue goes: the next step, or back to Review when the designer
 * came from Review's "Edit" link (?from=review).
 */
export function continueTo(orderId: string, next: string) {
  const fromReview = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("from") === "review";
  return fromReview ? `/orders/${orderId}/review` : `/orders/${orderId}/${next}`;
}
