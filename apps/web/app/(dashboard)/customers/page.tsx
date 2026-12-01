import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/Button";
import { ComingSoon } from "../ComingSoon";

export const metadata: Metadata = { title: "Customers" };

export default function Page() {
  return (
    <ComingSoon title="Customers" action={<ButtonLink href="/orders" variant="secondary">See orders by customer</ButtonLink>}>
      A directory of your customers with their measurements and order history is on its way. Customers you add with an order are already saved.
    </ComingSoon>
  );
}
