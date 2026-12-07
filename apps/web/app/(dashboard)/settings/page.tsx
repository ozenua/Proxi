"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Phones show the section list (rendered by SettingsShell); wider screens open My account. */
export default function Page() {
  const router = useRouter();
  useEffect(() => {
    if (window.matchMedia("(min-width: 768px)").matches) router.replace("/settings/account");
  }, [router]);
  return null;
}
