import type { Metadata } from "next";
import { Workspace } from "./Workspace";

export const metadata: Metadata = { title: "Workspace" };

export default function Page() {
  return <Workspace />;
}
