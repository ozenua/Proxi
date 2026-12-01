import type { Metadata } from "next";
import { BusinessProfileStep } from "./BusinessProfileStep";

export const metadata: Metadata = { title: "Business profile" };

export default function Page() {
  return <BusinessProfileStep />;
}
