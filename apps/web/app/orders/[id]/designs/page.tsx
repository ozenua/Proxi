import type { Metadata } from "next";
import { DesignsStep } from "./DesignsStep";

export const metadata: Metadata = { title: "New order · Designs & fabric" };

export default function Page() {
  return <DesignsStep />;
}
