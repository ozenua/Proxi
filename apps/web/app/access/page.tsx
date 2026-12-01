import type { Metadata } from "next";
import { AccessEntry } from "./AccessEntry";

export const metadata: Metadata = { title: "Your order", referrer: "no-referrer" };

export default function Page() {
  return <AccessEntry />;
}
