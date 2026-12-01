import type { Metadata } from "next";
import { VerifyEmail } from "./VerifyEmail";

export const metadata: Metadata = { title: "Check your email" };

export default function Page() {
  return <VerifyEmail />;
}
