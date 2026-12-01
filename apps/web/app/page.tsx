import { redirect } from "next/navigation";

/** Signed-out visitors are sent on to /login by the dashboard. */
export default function Home() {
  redirect("/overview");
}
