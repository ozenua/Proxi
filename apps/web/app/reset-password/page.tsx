import type { Metadata } from "next";
import { ResetPassword } from "./ResetPassword";

export const metadata: Metadata = { title: "Create a new password" };

export default function Page() {
  return <ResetPassword />;
}
