"use client";
import { useEffect, useRef, type ReactNode } from "react";
import s from "./setup.module.css";

/** Step title; takes focus on arrival so screen readers announce the new step. */
export function StepHeading({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);
  return (
    <h1 ref={ref} tabIndex={-1} className={s.heading}>
      {children}
    </h1>
  );
}
