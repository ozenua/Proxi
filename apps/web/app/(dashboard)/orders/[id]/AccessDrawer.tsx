"use client";
import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Controls";
import { Drawer } from "@/components/ui/Drawer";
import { Modal } from "@/components/ui/Modal";
import { TextArea } from "@/components/ui/TextArea";
import { api } from "@/lib/api";
import { ACCESS_STATE, dateTime, type Access } from "@/lib/workspace";
import { Switch } from "../../settings/parts";
import { Skeleton, useAction, useLoad } from "../../ws";
import s from "../../workspace.module.css";
import { useOrder } from "./OrderWorkspace";

type Confirm = null | "revoke" | "regenerate";

/**
 * Customer access controls (PRD §14, WS-ORD-13). Shows the access state, never
 * the raw token — except once, right after "Generate new link" without email,
 * so the designer can share it themselves.
 */
export function AccessDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { order, refresh } = useOrder();
  const { data, setData, error, reload } = useLoad<{ access: Access }>(open ? `/orders/${order.id}/customer-access` : null);
  const action = useAction(() => void refresh());
  const [message, setMessage] = useState("");
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setLink(null);
      setDone(null);
      setConfirm(null);
      action.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const access = data?.access;
  const canShare = order.status === "active" || order.status === "completed";

  async function send(path: "invitations" | "resend") {
    const out = await action.run(() => api<{ access: Access }>(`/orders/${order.id}/customer-access/${path}`, { body: { message: message || null } }));
    if (out) {
      setData(out);
      setMessage("");
      setDone(`Sent to ${out.access.email}.`);
    }
  }

  async function revoke() {
    const out = await action.run(() => api<{ access: Access }>(`/orders/${order.id}/customer-access/revoke`, { body: {} }));
    if (out) {
      setData(out);
      setConfirm(null);
      setLink(null);
      setDone("The customer’s link no longer works.");
    }
  }

  async function regenerate(sendEmail: boolean) {
    const out = await action.run(() => api<{ access: Access; url: string | null; emailed: boolean }>(`/orders/${order.id}/customer-access/regenerate`, { body: { send_email: sendEmail } }));
    if (out) {
      setData({ access: out.access });
      setConfirm(null);
      setLink(out.url);
      setDone(out.emailed ? `A new link was emailed to ${out.access.email}. The old one stopped working.` : "New link created. The old one stopped working.");
    }
  }

  return (
    <Drawer open={open} onClose={onClose} title="Customer access">
      <div className={s.form}>
        {error ? (
          <Alert title="We couldn’t load access">{error.message}</Alert>
        ) : !access ? (
          <Skeleton rows={2} />
        ) : (
          <>
            <div className={s.stackTight}>
              <div className={s.row}>
                <Badge tone={ACCESS_STATE[access.state].tone}>{ACCESS_STATE[access.state].label}</Badge>
              </div>
              <p className={s.muted}>{ACCESS_STATE[access.state].blurb}</p>
              <dl className={s.dl}>
                <dt>Email</dt>
                <dd>{access.email}</dd>
                {access.invitation_sent_at && (
                  <>
                    <dt>Last emailed</dt>
                    <dd>{dateTime(access.invitation_sent_at)}</dd>
                  </>
                )}
                {access.link_created_at && (
                  <>
                    <dt>Link created</dt>
                    <dd>{dateTime(access.link_created_at)}</dd>
                  </>
                )}
                {access.last_opened_at && (
                  <>
                    <dt>Last opened</dt>
                    <dd>{dateTime(access.last_opened_at)}</dd>
                  </>
                )}
                {access.link_expires_at && (
                  <>
                    <dt>Expires</dt>
                    <dd>{dateTime(access.link_expires_at)}</dd>
                  </>
                )}
              </dl>
              {access.invitation_status === "failed" && <p className={s.fieldError}>The last invitation email couldn’t be sent.</p>}
            </div>

            {done && (
              <Notice tone="success" title="Done">
                {done}
              </Notice>
            )}
            {action.error && !confirm && <Alert title="That didn’t go through">{action.error}</Alert>}

            {link && (
              <div className={s.stackTight}>
                <p className={s.small}>Copy this link now — it won’t be shown again.</p>
                <div className={s.copyBox}>
                  <code>{link}</code>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      void navigator.clipboard?.writeText(link).then(() => setCopied(true));
                    }}
                  >
                    {copied ? "Copied" : "Copy"}
                  </Button>
                </div>
              </div>
            )}

            {!canShare ? (
              <p className={s.muted}>Archived orders can’t be shared. Restore the order first.</p>
            ) : (
              <>
                <TextArea label="Personal note (optional)" value={message} onChange={(e) => setMessage(e.target.value)} rows={3} maxLength={1000} />
                <div className={s.formActions}>
                  {access.active ? (
                    <Button onClick={() => void send("resend")} loading={action.busy && !confirm} loadingLabel="Sending…">
                      Resend invitation
                    </Button>
                  ) : (
                    <Button onClick={() => void send(access.state === "not_invited" ? "invitations" : "resend")} loading={action.busy && !confirm} loadingLabel="Sending…">
                      {access.state === "not_invited" ? "Send invitation" : "Send a new link"}
                    </Button>
                  )}
                </div>
                {access.active && <p className={s.small}>For security, links are never stored. Resending emails a fresh link and the previous one stops working.</p>}
              </>
            )}

            <SectionsPanel orderId={order.id} />

            <div className={s.stackTight} style={{ borderTop: "1px solid var(--color-border)", paddingTop: 16 }}>
              <p className={s.cardTitle}>Link controls</p>
              <div className={s.formActions}>
                {canShare && (
                  <Button variant="secondary" size="sm" onClick={() => setConfirm("regenerate")}>
                    Generate new link
                  </Button>
                )}
                {access.active && (
                  <Button variant="secondary" size="sm" onClick={() => setConfirm("revoke")}>
                    Turn off access
                  </Button>
                )}
              </div>
            </div>
            <button type="button" className={s.small} style={{ background: "none", border: 0, padding: 0, textAlign: "left", cursor: "pointer" }} onClick={() => void reload()}>
              Refresh status
            </button>
          </>
        )}
      </div>

      <Modal
        open={confirm === "revoke"}
        onClose={() => setConfirm(null)}
        tone="danger"
        title="Turn off the customer’s access?"
        actions={
          <>
            <Button variant="secondary" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button variant="destructive" loading={action.busy} loadingLabel="Turning off…" onClick={() => void revoke()}>
              Turn off access
            </Button>
          </>
        }
      >
        Their link stops working immediately and anyone with it open is signed out. Other orders aren’t affected. You can send a new link later.
        {action.error && <span className={s.fieldError}> {action.error}</span>}
      </Modal>
      <Modal
        open={confirm === "regenerate"}
        onClose={() => setConfirm(null)}
        title="Generate a new link?"
        actions={
          <>
            <Button variant="secondary" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button variant="secondary" loading={action.busy} loadingLabel="Working…" onClick={() => void regenerate(false)}>
              New link, I’ll share it
            </Button>
            <Button loading={action.busy} loadingLabel="Sending…" onClick={() => void regenerate(true)}>
              New link and email it
            </Button>
          </>
        }
      >
        The current link stops working straight away. Use this if a link was shared with the wrong person.
        {action.error && <span className={s.fieldError}> {action.error}</span>}
      </Modal>
    </Drawer>
  );
}

type Sections = { production: boolean; designs: boolean; fittings: boolean; payments: boolean; collection: boolean; measurements: boolean };
const SECTION_LABELS: [keyof Sections, string][] = [
  ["production", "Production progress"],
  ["designs", "Design references"],
  ["fittings", "Fitting information"],
  ["payments", "Payment summary"],
  ["collection", "Collection & delivery"],
  ["measurements", "Measurements"],
];

/** Per-order override of Settings → Customer portal defaults. Each switch saves straight away. */
function SectionsPanel({ orderId }: { orderId: string }) {
  const { data, setData, error } = useLoad<{ sections: Sections }>(`/orders/${orderId}/portal-sections`);
  const action = useAction();

  async function toggle(key: keyof Sections, on: boolean) {
    if (!data) return;
    const previous = data;
    setData({ sections: { ...data.sections, [key]: on } });
    const out = await action.run(() => api<{ sections: Sections }>(`/orders/${orderId}/portal-sections`, { method: "PUT", body: { ...previous.sections, [key]: on } }));
    setData(out ?? previous);
  }

  return (
    <div className={s.stackTight} style={{ borderTop: "1px solid var(--color-border)", paddingTop: 16 }}>
      <p className={s.cardTitle}>What the customer sees</p>
      {error ? (
        <p className={s.fieldError}>{error.message}</p>
      ) : !data ? (
        <Skeleton rows={3} label="Loading what the customer sees" />
      ) : (
        <ul style={{ display: "flex", flexDirection: "column", gap: 4, margin: 0, padding: 0, listStyle: "none" }}>
          {SECTION_LABELS.map(([key, label]) => (
            <li key={key} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <span className={s.small}>{label}</span>
              <Switch hideLabel label={label} checked={data.sections[key]} disabled={action.busy} onChange={(on) => void toggle(key, on)} />
            </li>
          ))}
        </ul>
      )}
      {action.error && <p className={s.fieldError}>{action.error}</p>}
      <p className={s.small}>Internal notes are never shown. New orders start from Settings → Customer portal.</p>
    </div>
  );
}
