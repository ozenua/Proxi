import type { Metadata } from "next";
import { SignupStart } from "./SignupStart";

export const metadata: Metadata = { title: "Create your account" };

export default function Page() {
  return <SignupStart />;
}
