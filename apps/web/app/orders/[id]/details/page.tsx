import type { Metadata } from "next";
import { DetailsStep } from "./DetailsStep";

export const metadata: Metadata = { title: "New order · Order details" };

export default function Page() {
  return <DetailsStep />;
}
