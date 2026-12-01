import type { Metadata } from "next";
import { SetupProvider } from "./SetupProvider";

export const metadata: Metadata = { title: { default: "Complete setup", template: "%s · Proxi" } };

export default function SetupLayout({ children }: { children: React.ReactNode }) {
  return <SetupProvider>{children}</SetupProvider>;
}
