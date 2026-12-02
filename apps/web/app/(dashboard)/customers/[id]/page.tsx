import type { Metadata } from "next";
import { Suspense } from "react";
import { CustomerProfileView } from "./CustomerProfile";

export const metadata: Metadata = { title: "Customer" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <CustomerProfileView />
    </Suspense>
  );
}
