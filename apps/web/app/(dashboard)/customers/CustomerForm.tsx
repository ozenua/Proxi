"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Drawer";
import { emptyPhone, PhoneField, toPhone } from "@/components/ui/PhoneField";
import { TextArea } from "@/components/ui/TextArea";
import { TextField } from "@/components/ui/TextField";
import { api } from "@/lib/api";
import { formatPhone, phoneError } from "@/lib/orders";
import { customerName, type CustomerProfile, type DuplicateMatch } from "@/lib/workspace";
import { FieldError, useAction } from "../ws";
import s from "../workspace.module.css";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
type Fields = { first_name: string; last_name: string; email: string; phone: { dial: string; number: string }; whatsapp: { dial: string; number: string }; notes: string };

/**
 * Add / edit customer (PRD §17, WS-CUS-02). Uses the same validation as the
 * order flow's customer step. Likely duplicates (same email or phone in this
 * workspace) are shown for review; nothing is merged automatically.
 */
export function CustomerForm({ open, customer, onClose, onSaved }: { open: boolean; customer?: CustomerProfile; onClose: () => void; onSaved: (c: CustomerProfile) => void }) {
  const action = useAction();
  const [f, setF] = useState<Fields>({ first_name: "", last_name: "", email: "", phone: emptyPhone(), whatsapp: emptyPhone(), notes: "" });
  const [local, setLocal] = useState<Record<string, string>>({});
  const [matches, setMatches] = useState<DuplicateMatch[] | null>(null);

  useEffect(() => {
    if (!open) return;
    action.reset();
    setLocal({});
    setMatches(null);
    setF(
      customer
        ? {
            first_name: customer.first_name,
            last_name: customer.last_name ?? "",
            email: customer.email,
            phone: customer.phone ?? emptyPhone(),
            whatsapp: customer.whatsapp ?? emptyPhone(),
            notes: customer.notes ?? "",
          }
        : { first_name: "", last_name: "", email: "", phone: emptyPhone(), whatsapp: emptyPhone(), notes: "" },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function validate() {
    const e: Record<string, string> = {};
    if (!f.first_name.trim()) e.first_name = "Enter the customer’s first name.";
    if (!f.last_name.trim()) e.last_name = "Enter the customer’s last name.";
    if (!f.email.trim()) e.email = "Enter the customer’s email address.";
    else if (!EMAIL.test(f.email.trim())) e.email = "Enter a valid email address, e.g. name@example.com";
    const p = phoneError(toPhone(f.phone), "phone number");
    if (p) e.phone = p;
    const w = phoneError(toPhone(f.whatsapp), "WhatsApp number");
    if (w) e.whatsapp = w;
    setLocal(e);
    return Object.keys(e).length === 0;
  }

  async function save(allowDuplicate = false) {
    if (!validate()) return;
    const body = { first_name: f.first_name, last_name: f.last_name, email: f.email, phone: toPhone(f.phone), whatsapp: toPhone(f.whatsapp), notes: f.notes || null };
    const out = await action.run(() =>
      customer
        ? api<{ customer: CustomerProfile }>(`/customers/${customer.id}`, { method: "PATCH", body: { ...body, updated_at: customer.updated_at } })
        : api<{ customer: CustomerProfile }>("/customers", { body: { ...body, allow_duplicate: allowDuplicate } }),
    );
    if (out) onSaved(out.customer);
  }

  // A duplicate warning comes back as CUSTOMER_EXISTS with the matching records.
  useEffect(() => {
    if (action.code === "CUSTOMER_EXISTS") setMatches((action.details.matches as DuplicateMatch[]) ?? []);
  }, [action.code, action.details]);

  const err = (k: string) => local[k] ?? action.fields[k];

  return (
    <Drawer open={open} onClose={onClose} title={customer ? "Edit customer" : "Add customer"}>
      <form
        className={s.form}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save(false);
        }}
      >
        {action.error && action.code !== "CUSTOMER_EXISTS" && <Alert title="Not saved">{action.error}</Alert>}
        {matches && (
          <div className={s.card} style={{ background: "#fffbea", borderColor: "#f1e3a6" }} role="alert">
            <p className={s.cardTitle}>This might be someone you already have</p>
            <ul className={s.list}>
              {matches.map((m) => (
                <li key={m.id} className={s.listItem}>
                  <span className={s.listBody}>
                    <span className={s.listTitle}>
                      {customerName(m)}
                      {m.archived ? " (archived)" : ""}
                    </span>
                    <span className={s.small}>
                      Same {m.matched_on} · {m.email}
                      {m.phone ? ` · ${formatPhone(m.phone)}` : ""} · {m.order_count} order{m.order_count === 1 ? "" : "s"}
                    </span>
                  </span>
                  <Link href={`/customers/${m.id}`} className={s.link}>
                    Open
                  </Link>
                </li>
              ))}
            </ul>
            <div className={s.row}>
              <Button type="button" size="sm" variant="secondary" loading={action.busy} onClick={() => void save(true)}>
                Create a separate customer anyway
              </Button>
            </div>
          </div>
        )}
        <div className={s.grid2}>
          <div>
            <TextField label="First name" value={f.first_name} onChange={(e) => setF({ ...f, first_name: e.target.value })} maxLength={60} invalid={Boolean(err("first_name"))} autoComplete="off" />
            <FieldError message={err("first_name")} />
          </div>
          <div>
            <TextField label="Last name" value={f.last_name} onChange={(e) => setF({ ...f, last_name: e.target.value })} maxLength={60} invalid={Boolean(err("last_name"))} autoComplete="off" />
            <FieldError message={err("last_name")} />
          </div>
        </div>
        <div>
          <TextField label="Email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} maxLength={254} invalid={Boolean(err("email"))} autoComplete="off" />
          <FieldError message={err("email")} />
          {customer && f.email.trim().toLowerCase() !== customer.email && <p className={s.small}>Existing order links keep working. New invitations go to this address.</p>}
        </div>
        <div>
          <PhoneField label="Phone (optional)" value={f.phone} onChange={(v) => setF({ ...f, phone: v })} invalid={Boolean(err("phone"))} />
          <FieldError message={err("phone")} />
        </div>
        <div>
          <PhoneField label="WhatsApp (optional)" value={f.whatsapp} onChange={(v) => setF({ ...f, whatsapp: v })} invalid={Boolean(err("whatsapp"))} />
          <FieldError message={err("whatsapp")} />
        </div>
        <TextArea label="Private note (only your studio sees this)" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={3} maxLength={2000} />
        <div className={s.formActions}>
          <Button type="submit" loading={action.busy && !matches} loadingLabel="Saving…">
            {customer ? "Save changes" : "Add customer"}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
