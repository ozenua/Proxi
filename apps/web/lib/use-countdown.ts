"use client";
import { useEffect, useState } from "react";

/** Seconds remaining until `target` (ISO string or Date), ticking each second. */
export function useCountdown(target: string | Date | null): number {
  const compute = () => (target ? Math.max(0, Math.ceil((new Date(target).getTime() - Date.now()) / 1000)) : 0);
  const [left, setLeft] = useState(compute);
  useEffect(() => {
    setLeft(compute());
    if (!target) return;
    const id = setInterval(() => {
      const next = compute();
      setLeft(next);
      if (next <= 0) clearInterval(id);
    }, 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  return left;
}

export const formatCountdown = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
