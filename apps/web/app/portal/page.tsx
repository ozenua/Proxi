import type { Metadata } from "next";
import { PortalHome } from "./PortalHome";

export const metadata: Metadata = { title: "Your order", referrer: "no-referrer" };

export default function Page() {
  return <PortalHome />;
}
