import type { Metadata } from "next";
import { PreferencesStep } from "./PreferencesStep";

export const metadata: Metadata = { title: "Workspace preferences" };

export default function Page() {
  return <PreferencesStep />;
}
