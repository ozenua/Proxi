"use client";
import { Segmented } from "@/components/ui/Controls";
import { type DesignSummary, type Fitting, type GarmentRow } from "@/lib/workspace";
import { Card, LoadError, Skeleton, useLoad } from "../../../ws";
import s from "../../../workspace.module.css";
import { CommentThread } from "../../../CommentThread";
import { useOrder } from "../OrderWorkspace";
import { Adjustments } from "./Adjustments";
import { Conversation } from "./Conversation";
import { Designs } from "./Designs";
import { Fittings } from "./Fittings";
import { Fulfillment } from "./Fulfillment";
import { Garments } from "./Garments";
import { Production } from "./Production";

export function ConsolidatedGarments() {
  const { item, sub } = useOrder();
  if (sub === "design") return <Designs />;
  if (item) return <Garments />;
  return (
    <div className={s.stack}>
      <Garments />
      <Designs />
    </div>
  );
}

export function ConsolidatedProduction() {
  const { sub, go } = useOrder();
  const active = sub === "fittings" ? "fittings" : sub === "alterations" ? "alterations" : sub === "fulfillment" ? "fulfillment" : "progress";

  return (
    <div className={s.stack}>
      <nav aria-label="Production sections">
        <Segmented
          label="Production section"
          value={active}
          onChange={(value) => go("production", null, value === "progress" ? null : value)}
          options={[
            { value: "progress", label: "Production progress" },
            { value: "fittings", label: "Fittings" },
            { value: "alterations", label: "Alterations" },
            { value: "fulfillment", label: "Collection & Delivery" },
          ]}
        />
      </nav>
      {active === "progress" && <Production />}
      {active === "fittings" && <Fittings />}
      {active === "alterations" && <Adjustments />}
      {active === "fulfillment" && <Fulfillment />}
    </div>
  );
}

export function ConsolidatedMessages() {
  const { order, readOnly } = useOrder();
  const garments = useLoad<{ garments: GarmentRow[] }>(`/orders/${order.id}/garments`);
  const designs = useLoad<{ designs: DesignSummary[] }>(`/orders/${order.id}/designs`);
  const fittings = useLoad<{ fittings: Fitting[] }>(`/orders/${order.id}/fittings`);

  const error = garments.error ?? designs.error ?? fittings.error;

  return (
    <div className={s.stack}>
      <Conversation />
      <Card title="Contextual comments" id="contextual-comments">
        {error && <LoadError message={error.message} retry={() => { void garments.reload(); void designs.reload(); void fittings.reload(); }} />}
        {!garments.data || !designs.data || !fittings.data ? (
          <Skeleton rows={3} label="Loading contextual comments" />
        ) : (
          <div className={s.stack}>
            <Card title="Order" id="order-comments">
              <CommentThread orderId={order.id} contextType="order" readOnly={readOnly} subject="the order as a whole" />
            </Card>
            {garments.data.garments.filter((garment) => !garment.archived_at).map((garment) => (
              <Card title={garment.name} id={`garment-comments-${garment.id}`} key={garment.id}>
                <CommentThread orderId={order.id} contextType="garment" contextId={garment.id} readOnly={readOnly} subject={garment.name} />
              </Card>
            ))}
            {designs.data.designs.map((design) => (
              <Card title={`${design.title} · v${design.version}`} id={`design-comments-${design.id}`} key={design.id}>
                <CommentThread orderId={order.id} contextType="design" contextId={design.id} version={design.version} readOnly={readOnly} subject={`${design.title} version ${design.version}`} />
              </Card>
            ))}
            {fittings.data.fittings.map((fitting) => (
              <Card title={fitting.title} id={`fitting-comments-${fitting.id}`} key={fitting.id}>
                <CommentThread orderId={order.id} contextType="fitting" contextId={fitting.id} readOnly={readOnly} subject={fitting.title} />
              </Card>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
