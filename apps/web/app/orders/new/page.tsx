import type { Metadata } from "next";
import { Suspense } from "react";
import { AddCustomer } from "./AddCustomer";

export const metadata: Metadata = { title: "New order · Customer" };

export default function Page() {
  return (
    <Suspense>
      <AddCustomer />
    </Suspense>
  );
}
