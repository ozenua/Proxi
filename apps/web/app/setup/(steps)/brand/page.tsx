import type { Metadata } from "next";
import { BrandIdentityStep } from "./BrandIdentityStep";

export const metadata: Metadata = { title: "Brand identity" };

export default function Page() {
  return <BrandIdentityStep />;
}
