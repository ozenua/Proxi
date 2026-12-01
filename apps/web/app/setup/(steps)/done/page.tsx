import type { Metadata } from "next";
import { ReadyStep } from "./ReadyStep";

export const metadata: Metadata = { title: "Ready to go" };

export default function Page() {
  return <ReadyStep />;
}
