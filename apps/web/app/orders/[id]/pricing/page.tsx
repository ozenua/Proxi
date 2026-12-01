import type { Metadata } from "next";
import { PricingStep } from "./PricingStep";

export const metadata: Metadata = { title: "New order · Pricing" };

export default function Page() {
  return <PricingStep />;
}
