import type { Metadata } from "next";
import { AccountDetails } from "./AccountDetails";

export const metadata: Metadata = { title: "Set up your account" };

export default function Page() {
  return <AccountDetails />;
}
