import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/Button";
import { ComingSoon } from "../ComingSoon";

export const metadata: Metadata = { title: "Settings" };

export default function Page() {
  return (
    <ComingSoon title="Settings" action={<ButtonLink href="/setup/business" variant="secondary">Edit workspace setup</ButtonLink>}>
      Full workspace settings are coming. For now you can update your business profile, brand and preferences through workspace setup.
    </ComingSoon>
  );
}
