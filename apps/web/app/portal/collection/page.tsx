"use client";
import { useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Controls";
import { Modal } from "@/components/ui/Modal";
import { TextArea } from "@/components/ui/TextArea";
import { api } from "@/lib/api";
import { dateTime, shortDate, type Attachment, type Fulfillment } from "@/lib/portal";
import { PortalHeader } from "../PortalShell";
import { FilePicker, LoadError, Loading, useAction, useLoad } from "../parts";
import s from "../portal.module.css";

const STATUS: Record<Fulfillment["status"], { label: string; tone: BadgeTone }> = {
  not_ready: { label: "Not ready yet", tone: "neutral" },
  ready: { label: "Ready", tone: "success" },
  out_for_delivery: { label: "Out for delivery", tone: "info" },
  delivered: { label: "Delivered", tone: "success" },
};

/** Collection / delivery (FE-11): details, confirm receipt, report a problem. */
export default function Collection() {
  const { data, setData, error, reload } = useLoad<{ fulfillment: Fulfillment }>("/customer-portal/fulfillment");
  const action = useAction();
  const [confirm, setConfirm] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);

  if (error) return <LoadError message={error} retry={reload} />;
  if (!data) return <Loading />;
  const f = data.fulfillment;
  const delivery = f.method === "delivery";
  const st = STATUS[f.status];

  async function post(path: string, body: unknown) {
    const out = await action.run(() => api<{ fulfillment: Fulfillment }>(`/customer-portal/fulfillment/${path}`, { method: "POST", body }));
    if (out) {
      setData(out);
      setConfirm(false);
      setReporting(false);
      setDescription("");
      setFiles([]);
    }
  }

  return (
    <>
      <PortalHeader title={delivery ? "Delivery" : f.method === "collection" ? "Collection" : "Collection / Delivery"} lead={f.method ? undefined : "Your designer will confirm how you’ll receive your order."} action={<Badge tone={st.tone}>{st.label}</Badge>} />
      <div className={s.grid}>
        <div className={s.col}>
          {action.error && <Alert title="That didn’t go through">{action.error}</Alert>}
          {f.receipt_confirmed_at && !f.open_issue && (
            <Notice tone="success" title="You confirmed you received your order" actions={<ButtonLink href="/portal/feedback">Share feedback</ButtonLink>}>
              Confirmed {dateTime(f.receipt_confirmed_at)}. Thank you!
            </Notice>
          )}
          {f.open_issue && (
            <Notice tone="warning" title="We’re looking into your report">
              Your designer has been told and will get back to you.
            </Notice>
          )}
          <section className={s.card} aria-labelledby="details">
            <h2 id="details" className={s.cardTitle}>
              {delivery ? "Delivery details" : "Collection details"}
            </h2>
            {f.method ? (
              <dl className={s.dl}>
                {f.date && (
                  <>
                    <dt>Date</dt>
                    <dd>
                      {shortDate(f.date)}
                      {f.window ? ` · ${f.window}` : ""}
                    </dd>
                  </>
                )}
                {f.address && (
                  <>
                    <dt>{delivery ? "Address" : "Where"}</dt>
                    <dd style={{ whiteSpace: "pre-line" }}>{f.address}</dd>
                  </>
                )}
                {f.tracking_reference && (
                  <>
                    <dt>Tracking</dt>
                    <dd>{f.tracking_reference}</dd>
                  </>
                )}
                {f.instructions && (
                  <>
                    <dt>Instructions</dt>
                    <dd>{f.instructions}</dd>
                  </>
                )}
                {f.contact_phone && (
                  <>
                    <dt>Contact</dt>
                    <dd>
                      <a href={`tel:${f.contact_phone.replace(/\s/g, "")}`} className={s.textLink}>
                        {f.contact_phone}
                      </a>
                    </dd>
                  </>
                )}
              </dl>
            ) : (
              <p className={s.muted}>Details will appear here once your order is nearly ready.</p>
            )}
          </section>
          {f.issues.length > 0 && (
            <section className={s.card} aria-labelledby="issues">
              <h2 id="issues" className={s.cardTitle}>
                Reported problems
              </h2>
              <ul className={s.list}>
                {f.issues.map((i) => (
                  <li key={i.id} className={s.listItem} style={{ alignItems: "flex-start" }}>
                    <span className={s.listBody}>
                      <span className={s.muted} style={{ color: "var(--color-ink)" }}>
                        {i.description}
                      </span>
                      <span className={s.small}>{dateTime(i.created_at)}</span>
                    </span>
                    <Badge tone={i.status === "open" ? "warning" : "success"}>{i.status === "open" ? "Open" : "Resolved"}</Badge>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <div className={s.col}>
          {f.status !== "not_ready" && !f.receipt_confirmed_at && (
            <section className={s.card}>
              <h2 className={s.cardTitle}>Got your order?</h2>
              <p className={s.muted}>Let your designer know once everything is with you.</p>
              <Button block onClick={() => setConfirm(true)}>
                I’ve received my order
              </Button>
            </section>
          )}
          {f.status !== "not_ready" &&
            (reporting ? (
              <form
                className={s.card}
                onSubmit={(e) => {
                  e.preventDefault();
                  void post("report-issue", { description, attachment_ids: files.map((x) => x.id) });
                }}
              >
                <h2 className={s.cardTitle}>Report a problem</h2>
                <TextArea label="What went wrong?" value={description} onChange={(e) => setDescription(e.target.value)} rows={4} maxLength={4000} required />
                <FilePicker value={files} onChange={setFiles} label="Add photos" />
                <div className={s.row}>
                  <Button type="submit" loading={action.busy} loadingLabel="Sending…" disabled={!description.trim()}>
                    Send report
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setReporting(false)}>
                    Cancel
                  </Button>
                </div>
              </form>
            ) : (
              <section className={s.card}>
                <p className={s.muted}>Something missing, damaged or not right?</p>
                <div>
                  <Button variant="secondary" onClick={() => setReporting(true)}>
                    Report a problem
                  </Button>
                </div>
              </section>
            ))}
        </div>
      </div>
      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Confirm you’ve received your order?"
        actions={
          <>
            <Button variant="secondary" onClick={() => setConfirm(false)}>
              Not yet
            </Button>
            <Button loading={action.busy} loadingLabel="Confirming…" onClick={() => void post("confirm-receipt", {})}>
              Yes, I have it
            </Button>
          </>
        }
      >
        This tells your designer the order is complete. You can still report a problem afterwards.
      </Modal>
    </>
  );
}
