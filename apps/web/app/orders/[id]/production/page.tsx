import type { Metadata } from "next";
import { ProductionStep } from "./ProductionStep";

export const metadata: Metadata = { title: "New order · Production" };

export default function Page() {
  return <ProductionStep />;
}
