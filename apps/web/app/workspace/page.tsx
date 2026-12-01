import { redirect } from "next/navigation";

/** Old landing URL; the dashboard lives at /overview now. */
export default function Page() {
  redirect("/overview");
}
