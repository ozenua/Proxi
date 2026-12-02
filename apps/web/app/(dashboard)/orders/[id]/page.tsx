import type { Metadata } from "next";
import { Suspense } from "react";
import { OrderWorkspace } from "./OrderWorkspace";

export const metadata: Metadata = { title: "Order" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <OrderWorkspace />
    </Suspense>
  );
}
