import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SettingsShell } from "./SettingsShell";

export const metadata: Metadata = { title: "Settings" };

export default function Layout({ children }: { children: ReactNode }) {
  return <SettingsShell>{children}</SettingsShell>;
}
