import type { Metadata } from "next";
import { PublishedOrder } from "./Published";

export const metadata: Metadata = { title: "Order published" };

export default function Page() {
  return <PublishedOrder />;
}
