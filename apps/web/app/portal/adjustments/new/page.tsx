"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { TextArea } from "@/components/ui/TextArea";
import { TextField } from "@/components/ui/TextField";
import { api } from "@/lib/api";
import { dateTime, type Adjustment, type Attachment, type Fitting, type OrderDetail } from "@/lib/portal";
import { PortalHeader } from "../../PortalShell";
import { FilePicker, LoadError, Loading, useAction, useLoad } from "../../parts";
import s from "../../portal.module.css";

const NONE = "none";

/** New adjustment request (FE-08). */
export default function NewAdjustment() {
  const router = useRouter();
  const order = useLoad<OrderDetail>("/customer-portal/order");
  const production = useLoad<{ fittings: Fitting[] }>("/customer-portal/production");
  const action = useAction();
  const [garment, setGarment] = useState<string>(NONE);
  const [fitting, setFitting] = useState<string>(NONE);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);

  const loadError = order.error ?? production.error;
  if (loadError) return <LoadError message={loadError} retry={() => void Promise.all([order.reload(), production.reload()])} />;
  if (!order.data || !production.data) return <Loading />;

  async function submit() {
    const out = await action.run(() =>
      api<{ adjustment: Adjustment }>("/customer-portal/adjustments", {
        body: { garment_id: garment === NONE ? null : garment, fitting_id: fitting === NONE ? null : fitting, title, description, attachment_ids: files.map((f) => f.id) },
      }),
    );
    if (out) router.push(`/portal/adjustments/${out.adjustment.id}`);
  }

  return (
    <>
      <Link href="/portal/adjustments" className={s.back}>
        ← Adjustments
      </Link>
      <PortalHeader title="New adjustment" lead="Your designer will review it and reply here." />
      <form
        className={s.card}
        style={{ maxWidth: 640 }}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {action.error && <Alert title="Request not sent">{action.error}</Alert>}
        <Select
          label="Garment"
          value={garment}
          onChange={setGarment}
          options={[{ value: NONE, label: "Whole order" }, ...order.data.garments.map((g) => ({ value: g.id, label: g.name }))]}
          invalid={!!action.fields.garment_id}
        />
        {production.data.fittings.length > 0 && (
          <Select
            label="Related fitting (optional)"
            value={fitting}
            onChange={setFitting}
            options={[{ value: NONE, label: "None" }, ...production.data.fittings.map((f) => ({ value: f.id, label: `${f.title} · ${dateTime(f.starts_at)}` }))]}
          />
        )}
        <TextField label="Short title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required invalid={!!action.fields.title} />
        <TextArea label="What needs adjusting?" value={description} onChange={(e) => setDescription(e.target.value)} rows={5} maxLength={4000} required invalid={!!action.fields.description} />
        <FilePicker value={files} onChange={setFiles} label="Add photos" />
        <div className={s.row}>
          <Button type="submit" loading={action.busy} loadingLabel="Sending…" disabled={!title.trim() || !description.trim()}>
            Send request
          </Button>
          <Button type="button" variant="ghost" onClick={() => router.push("/portal/adjustments")}>
            Cancel
          </Button>
        </div>
      </form>
    </>
  );
}
