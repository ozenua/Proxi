import type { Metadata } from "next";
import { ReviewStep } from "./ReviewStep";

export const metadata: Metadata = { title: "New order · Review" };

export default function Page() {
  return <ReviewStep />;
}
