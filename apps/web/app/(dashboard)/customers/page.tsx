import type { Metadata } from "next";
import { Suspense } from "react";
import { CustomersList } from "./CustomersList";

export const metadata: Metadata = { title: "Customers" };

export default function Page() {
  return (
    <Suspense>
      <CustomersList />
    </Suspense>
  );
}
