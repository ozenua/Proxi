"use client";
import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Drawer";
import { TextArea } from "@/components/ui/TextArea";
import { TextField } from "@/components/ui/TextField";
import { api } from "@/lib/api";
import type { OrderHeader } from "@/lib/workspace";
import { DateInput, FieldError, useAction } from "../../ws";
import s from "../../workspace.module.css";
import { useOrder } from "./OrderWorkspace";

/** Edit order metadata. Sends updated_at so a stale form can't overwrite newer changes. */
export function EditOrderDrawer({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: (o: OrderHeader) => void }) {
  const { order } = useOrder();
  const action = useAction();
  const [f, setF] = useState({ title: "", occasion: "", description: "", expected_completion: "" });

  useEffect(() => {
    if (open) {
      setF({ title: order.title ?? "", occasion: order.occasion ?? "", description: order.description ?? "", expected_completion: order.expected_completion ?? "" });
      action.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function save() {
    const out = await action.run(() =>
      api<{ order: OrderHeader }>(`/orders/${order.id}`, {
        method: "PATCH",
        body: { title: f.title, occasion: f.occasion || null, description: f.description || null, expected_completion: f.expected_completion || null, updated_at: order.updated_at },
      }),
    );
    if (out) {
      onSaved(out.order);
      onClose();
    }
  }

  return (
    <Drawer open={open} onClose={onClose} title="Edit order details">
      <form
        className={s.form}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {action.error && <Alert title="Not saved">{action.error}</Alert>}
        <div>
          <TextField label="Order name" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={120} required invalid={Boolean(action.fields.title)} />
          <FieldError message={action.fields.title} />
        </div>
        <TextField label="Occasion (optional)" value={f.occasion} onChange={(e) => setF({ ...f, occasion: e.target.value })} maxLength={60} />
        <TextArea label="Description (only you see this)" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} rows={4} maxLength={2000} />
        <DateInput label="Expected completion" value={f.expected_completion} onChange={(v) => setF({ ...f, expected_completion: v })} error={action.fields.expected_completion} />
        <p className={s.small}>The order reference ({order.reference}) can’t change after publishing.</p>
        <div className={s.formActions}>
          <Button type="submit" loading={action.busy} loadingLabel="Saving…" disabled={!f.title.trim()}>
            Save changes
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
