import type { Metadata } from "next";
import { ComingSoon } from "../ComingSoon";

export const metadata: Metadata = { title: "Activity" };

export default function Page() {
  return <ComingSoon title="Activity">A timeline of what happened across your orders — approvals, payments and customer messages — will appear here.</ComingSoon>;
}
