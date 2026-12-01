import { OrderDraftProvider } from "./OrderDraftProvider";

export default function OrderLayout({ children }: { children: React.ReactNode }) {
  return <OrderDraftProvider>{children}</OrderDraftProvider>;
}
