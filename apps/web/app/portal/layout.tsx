import type { Metadata } from "next";
import { PortalProvider } from "./PortalProvider";
import { PortalShell } from "./PortalShell";

export const metadata: Metadata = { title: { default: "Your order", template: "%s · Your order" }, robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <PortalProvider>
      <PortalShell>{children}</PortalShell>
    </PortalProvider>
  );
}
