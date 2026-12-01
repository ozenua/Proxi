"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { FlowActions, FlowShell } from "@/components/order-flow/FlowShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { api, ApiError } from "@/lib/api";
import { formatPhone } from "@/lib/orders";
import {
  FABRIC_SOURCES,
  FABRIC_STATUSES,
  formatDate,
  formatMoney,
  fullName,
  LINK_KEY,
  MEASUREMENT_LABELS,
  neededFor,
  PAYMENT_STATUS,
  stepHref,
  type StepSlug,
} from "@/lib/order-flow";
import { useDraft } from "../OrderDraftProvider";
import s from "../steps.module.css";

/** Step 7 — review & publish (Figma ORD-07). */
export function ReviewStep() {
  const router = useRouter();
  const { order, workspaceName, currency: wsCurrency, save } = useDraft();
  const [confirm, setConfirm] = useState(false);
  const [emailLink, setEmailLink] = useState(true);
  const [sendApprovals, setSendApprovals] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [missing, setMissing] = useState<string[]>([]);

  const c = order.customer;
  const name = c.first_name;
  const currency = order.pricing.currency ?? wsCurrency;
  const m = order.measurements;
  const profile = m.profile;
  const needed = neededFor(order.garments);
  const missingMeasures = [...needed.keys()].filter((k) => !profile?.values[k]).map((k) => MEASUREMENT_LABELS[k]);
  const images = order.files.filter((f) => f.kind === "image");
  const docs = order.files.filter((f) => f.kind === "document");
  const visibleFiles = order.files.filter((f) => f.visibility === "customer");
  const privateFiles = order.files.filter((f) => f.visibility === "business");
  const approvals = order.files.filter((f) => f.approval_requested && f.visibility === "customer");
  const stages = order.production.stages;
  const activeStages = stages.filter((x) => x.status !== "skipped");
  const visibleStages = activeStages.filter((x) => x.visible);
  const hiddenStages = stages.filter((x) => !x.visible || x.status === "skipped");
  const pay = order.pricing.summary;
  const p = order.production;
  const fabric = order.fabric;

  const edit = (slug: StepSlug) => `${stepHref(order.id, slug)}${slug === "customer" ? "&" : "?"}from=review`;

  async function publish() {
    setPublishing(true);
    setFailed(null);
    try {
      const res = await api<{ url: string }>(`/orders/${order.id}/publish`, { body: { email_link: emailLink, send_approvals: sendApprovals } });
      // The link exists only in this response; keep it for the share page.
      sessionStorage.setItem(LINK_KEY(order.id), res.url);
      router.replace(`/orders/${order.id}/published`);
    } catch (err) {
      setPublishing(false);
      setConfirm(false);
      if (err instanceof ApiError && err.code === "VALIDATION_ERROR") {
        setMissing(Object.values(err.fields));
        return;
      }
      setFailed(err instanceof ApiError ? err.message : "Something went wrong.");
    }
  }

  const visibleList = [
    "Order name, garments & quantities",
    visibleFiles.filter((f) => f.kind === "image").length > 0 && `${visibleFiles.filter((f) => f.kind === "image").length} design reference${visibleFiles.filter((f) => f.kind === "image").length === 1 ? "" : "s"}${approvals.length ? ` (${approvals.map((a) => a.title).join(", ")} approval requested)` : ""}`,
    visibleStages.length > 0 && `${visibleStages.length} production stage${visibleStages.length === 1 ? "" : "s"} & key dates`,
    (pay.total != null || pay.paid > 0) && "Payment summary & history",
    ...visibleFiles.filter((f) => f.kind === "document").map((f) => f.file_name),
    m.visible && profile && `Measurements (profile v${profile.version})`,
  ].filter(Boolean) as string[];

  const privateList = [
    !m.visible && profile && `Measurements (profile v${profile.version})`,
    c.notes && "Customer notes",
    ...privateFiles.map((f) => `${f.kind === "image" ? "Design reference" : "Document"} (${f.title})`),
    fabric?.notes && "Fabric notes",
    ...hiddenStages.map((x) => `Hidden stage: ${x.name}${x.status === "skipped" ? " (skipped)" : ""}`),
  ].filter(Boolean) as string[];

  return (
    <FlowShell
      step={7}
      width={880}
      workspaceName={workspaceName}
      save={save}
      onSaveAndExit={() => router.push("/overview")}
      title="Review the order."
      lead={`Check every section and what ${name} will see before you publish.`}
    >
      {failed && (
        <Alert title="Couldn’t publish — nothing was shared">
          {failed} Your draft is intact.{" "}
          <button type="button" className={s.textBtn} onClick={() => setConfirm(true)}>
            Try again
          </button>
        </Alert>
      )}
      {missing.length > 0 && <Alert title="This order isn’t ready to publish yet">{missing.join(" ")}</Alert>}

      <div className={s.reviewGrid}>
        <div className={s.reviewCol}>
          <ReviewCard title="Customer" href={edit("customer")}>
            <Row label="Name">{fullName(c)}</Row>
            <Row label="Email">{c.email}</Row>
            <Row label="Phone / WhatsApp">{c.phone ? formatPhone(c.phone) : "—"}{c.whatsapp && c.phone && formatPhone(c.whatsapp) !== formatPhone(c.phone) ? ` · ${formatPhone(c.whatsapp)}` : ""}</Row>
          </ReviewCard>

          <ReviewCard title="Garments" href={edit("details")}>
            <Row label="Order">
              {order.title ?? "—"} · {order.reference}
            </Row>
            {order.occasion && <Row label="Occasion">{order.occasion}</Row>}
            {order.garments.map((g, i) => (
              <Row key={g.id ?? i} label={String(i + 1)}>
                {g.name} · {g.type} · Qty {g.quantity}
              </Row>
            ))}
            {order.garments.length === 0 && <Row label="—">No garments yet</Row>}
          </ReviewCard>

          <ReviewCard title="Measurements" tag={m.visible ? "Customer visible" : "Business only"} href={edit("measurements")}>
            <Row label="Profile">{profile ? `v${profile.version} · ${Object.keys(profile.values).length} of ${Object.keys(MEASUREMENT_LABELS).length} recorded` : m.mode === "later" ? "Adding later" : "Not started"}</Row>
            {missingMeasures.length > 0 && <Row label="Missing">{missingMeasures.join(", ")}</Row>}
          </ReviewCard>

          <ReviewCard title="Fabric" href={edit("designs")}>
            {fabric ? (
              <>
                <Row label="Source">{FABRIC_SOURCES.find((f) => f.value === fabric.source)?.title}</Row>
                <Row label="Fabric">{[fabric.type, fabric.colour, fabric.quantity].filter(Boolean).join(" · ") || "—"}</Row>
                {fabric.status && <Row label="Status">{FABRIC_STATUSES.find((f) => f.value === fabric.status)?.label}</Row>}
              </>
            ) : (
              <Row label="—">No fabric details (optional)</Row>
            )}
          </ReviewCard>
        </div>

        <div className={s.reviewCol}>
          <ReviewCard title="Design references" tag={`${visibleFiles.length} customer visible`} href={edit("designs")}>
            <Row label="References">
              {images.length} image{images.length === 1 ? "" : "s"} · {docs.length} document{docs.length === 1 ? "" : "s"}
            </Row>
            <Row label="Approval">{approvals.length ? approvals.map((a) => `${a.title} v${a.version}`).join(", ") + " — requested on publish" : "None requested"}</Row>
            {images.length > 0 && (
              <div className={s.thumbs}>
                {images.slice(0, 6).map((f) => (
                  <span key={f.id}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={f.url} alt={f.title} />
                  </span>
                ))}
              </div>
            )}
          </ReviewCard>

          <ReviewCard title="Production timeline" href={edit("production")}>
            <Row label="Dates">
              {[p.production_start && `Start ${formatDate(p.production_start, { day: "numeric", month: "short" })}`, p.first_fitting && `Fitting ${formatDate(p.first_fitting, { day: "numeric", month: "short" })}`, p.expected_completion && `Ready ${formatDate(p.expected_completion, { day: "numeric", month: "short" })}`]
                .filter(Boolean)
                .join(" · ") || "No dates yet"}
            </Row>
            <Row label="Stages">
              {activeStages.length} active{stages.length - activeStages.length ? ` · ${stages.length - activeStages.length} skipped` : ""}
            </Row>
          </ReviewCard>

          <ReviewCard title="Pricing & deposit" href={edit("pricing")}>
            <Row label="Total">{formatMoney(pay.total, currency)}</Row>
            <Row label="Paid">{formatMoney(pay.paid, currency)}</Row>
            {pay.balance != null && <Row label={pay.balance < 0 ? "Overpaid" : "Balance"}>{formatMoney(Math.abs(pay.balance), currency)}</Row>}
            <div>
              <Badge tone={PAYMENT_STATUS[pay.status].tone}>{PAYMENT_STATUS[pay.status].label}</Badge>
            </div>
          </ReviewCard>
        </div>
      </div>

      <section className={s.audience} aria-labelledby="audience-title">
        <h2 id="audience-title" className={s.sectionTitle}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/eye.svg" alt="" width={20} height={20} /> What {name} will see
        </h2>
        <div className={s.audienceGrid}>
          <div className={`${s.audienceBox} ${s.visibleBox}`}>
            <h3>Customer visible</h3>
            <ul>{visibleList.map((x) => <li key={x}>{x}</li>)}</ul>
          </div>
          <div className={`${s.audienceBox} ${s.privateBox}`}>
            <h3>Business only</h3>
            {privateList.length ? <ul>{privateList.map((x) => <li key={x}>{x}</li>)}</ul> : <p className={s.caption}>Nothing private in this order.</p>}
          </div>
        </div>
        <p className={s.caption}>Business-only items are enforced by permissions on the server — they’re never sent to the portal.</p>
      </section>

      <FlowActions>
        <Button type="button" onClick={() => setConfirm(true)}>
          Publish order
        </Button>
        <Button type="button" variant="secondary" onClick={() => router.push("/overview")}>
          Save as draft
        </Button>
        <Button type="button" variant="ghost" onClick={() => router.push(stepHref(order.id, "pricing"))}>
          Go back to editing
        </Button>
      </FlowActions>

      <Modal
        open={confirm}
        onClose={() => !publishing && setConfirm(false)}
        icon="/icons/info-circle.svg"
        title="Publish this order?"
        actions={
          <>
            <Button type="button" onClick={publish} loading={publishing} loadingLabel="Publishing…">
              Publish order
            </Button>
            <Button type="button" variant="secondary" onClick={() => setConfirm(false)} disabled={publishing}>
              Cancel
            </Button>
          </>
        }
      >
        <p>Publishing creates a customer-accessible order portal for {name}. You can share the link right away or email it.</p>
        <div className={s.approveRow} style={{ marginTop: 16, flexDirection: "column", gap: 4 }}>
          <p className={s.garmentName}>Anyone with the link can view this order</p>
          <p className={s.caption}>No account or password needed. Measurements, notes and business-only files stay private. You can revoke or regenerate the link anytime.</p>
        </div>
        <fieldset disabled={publishing} style={{ border: 0, margin: "16px 0 0", padding: 0, display: "flex", flexDirection: "column", gap: 12 }}>
          <legend className="visually-hidden">Publishing options</legend>
          <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14, color: "var(--color-ink)" }}>
            <input type="checkbox" checked={emailLink} onChange={(e) => setEmailLink(e.target.checked)} style={{ width: 18, height: 18, accentColor: "#111" }} />
            Email the order link to {c.email}
          </label>
          {approvals.length > 0 && (
            <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14, color: "var(--color-ink)" }}>
              <input type="checkbox" checked={sendApprovals} onChange={(e) => setSendApprovals(e.target.checked)} style={{ width: 18, height: 18, accentColor: "#111" }} />
              Send approval request for {approvals.map((a) => `${a.title} v${a.version}`).join(", ")}
            </label>
          )}
        </fieldset>
      </Modal>
    </FlowShell>
  );
}

function ReviewCard({ title, tag, href, children }: { title: string; tag?: string; href: string; children: ReactNode }) {
  return (
    <section className={s.reviewCard} aria-label={title}>
      <div className={s.reviewHead}>
        <h2 className={s.reviewTitle}>
          {title} {tag && <span className={s.reviewTag}>{tag}</span>}
        </h2>
        <Link href={href} className={s.editLink} aria-label={`Edit ${title.toLowerCase()}`}>
          Edit
        </Link>
      </div>
      <dl className={s.dl}>{children}</dl>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}
