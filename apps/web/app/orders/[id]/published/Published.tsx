"use client";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { TextArea } from "@/components/ui/TextArea";
import { api, ApiError, type AuthResult } from "@/lib/api";
import { LINK_KEY, type OrderFile } from "@/lib/order-flow";
import type { Overview } from "@/lib/orders";
import type { SetupState } from "@/lib/setup";
import flow from "@/components/order-flow/flow.module.css";
import s from "../steps.module.css";
import p from "./published.module.css";

type Published = {
  id: string;
  reference: string;
  title: string | null;
  status: string;
  customer: { id: string; first_name: string; last_name: string | null; email: string };
  garment_count: number;
  awaiting_approval: Array<{ id: string; title: string; version: number }>;
  invitation: { status: "not_sent" | "sent" | "failed"; sent_at: string | null };
  cover: OrderFile | null;
};

const INVITE = { not_sent: { label: "Not sent", tone: "neutral" }, sent: { label: "Sent", tone: "success" }, failed: { label: "Failed", tone: "error" } } as const;

/** "Your order is ready" — share the customer portal (Figma ORD-08). */
export function PublishedOrder() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [order, setOrder] = useState<Published | null>(null);
  const [workspace, setWorkspace] = useState("");
  const [first, setFirst] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [regen, setRegen] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setUrl(sessionStorage.getItem(LINK_KEY(id)));
    Promise.all([api<{ order: Published }>(`/orders/${id}/published`), api<SetupState>("/workspace/setup"), api<AuthResult>("/auth/me"), api<Overview>("/overview")])
      .then(([res, setup, me, overview]) => {
        const o = res.order;
        setOrder(o);
        setWorkspace(setup.business.display_name || me.business.name);
        setFirst(overview.orders.active + overview.orders.completed <= 1);
        const approval = o.awaiting_approval[0];
        setMessage(`Hi ${o.customer.first_name}, your ${o.title ?? "order"} is set up. Follow progress${approval ? `, approve the ${approval.title.toLowerCase()}` : ""} and message me here.`);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) return router.replace("/login");
        if (err instanceof ApiError && err.status === 409) return router.replace(`/orders/${id}/details`);
        setError(err instanceof ApiError ? err.message : "Something went wrong.");
      });
  }, [id, router]);

  async function copy() {
    if (!url) return;
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }

  async function send() {
    if (!url) return;
    setSending(true);
    setSendError(null);
    try {
      const res = await api<{ order: Published }>(`/orders/${id}/invitation`, { body: { token: url.split("#")[1], message } });
      setOrder(res.order);
      if (res.order.invitation.status === "failed") setSendError("The email couldn’t be delivered. Retry, or copy the link and share it on WhatsApp.");
    } catch (err) {
      setSendError(err instanceof ApiError ? err.message : "Couldn’t send the invitation.");
    } finally {
      setSending(false);
    }
  }

  async function regenerate() {
    setRegenerating(true);
    try {
      const res = await api<{ url: string }>(`/orders/${id}/access-link`, { body: { send_email: false } });
      sessionStorage.setItem(LINK_KEY(id), res.url);
      setUrl(res.url);
      setRegen(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn’t create a new link.");
    } finally {
      setRegenerating(false);
    }
  }

  if (error) {
    return (
      <div className={flow.page}>
        <div className={flow.content}>
          <Alert title="We couldn’t load this order">{error}</Alert>
        </div>
      </div>
    );
  }
  if (!order) return null;

  const c = order.customer;
  const fullName = [c.first_name, c.last_name].filter(Boolean).join(" ");
  const invite = INVITE[order.invitation.status];

  return (
    <div className={flow.page}>
      <header className={flow.topBar}>
        <div className={flow.workspace}>
          <span className={flow.logo}>Proxi</span>
          <span className={flow.rule} aria-hidden="true" />
          <span className={flow.workspaceName}>{workspace}</span>
        </div>
        <div className={flow.right}>
          <Badge tone="success">Published</Badge>
          <ButtonLink href="/overview" variant="secondary" size="sm">
            Go to overview
          </ButtonLink>
        </div>
      </header>

      <main className={flow.content} style={{ maxWidth: 560, marginTop: 48 }}>
        <div className={p.badge}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/tick-circle-lg.svg" alt="" width={32} height={32} />
        </div>
        <div className={flow.header}>
          <h1 className={flow.title}>{first ? "Your first order is ready!" : "Your order is ready!"}</h1>
          <p className={flow.lead}>Your customer’s order portal has been created. Share the link so they can follow the production process, review designs and stay updated.</p>
        </div>

        <div className={p.orderCard}>
          <span className={p.cover}>
            {order.cover && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={order.cover.url} alt="" />
            )}
          </span>
          <span className={s.docText}>
            <span className={s.garmentName}>{order.title ?? order.reference}</span>
            <span className={s.caption}>
              {fullName} · {order.reference} · {order.garment_count} garment{order.garment_count === 1 ? "" : "s"}
            </span>
          </span>
          {order.awaiting_approval.length > 0 ? <Badge tone="warning">Awaiting approval</Badge> : <Badge tone="success">Active</Badge>}
        </div>

        <section className={s.stack} style={{ gap: 10 }} aria-labelledby="link-title">
          <h2 id="link-title" className={s.garmentName}>
            Customer portal link
          </h2>
          {url ? (
            <>
              <div className={p.linkField}>
                <span className={p.link} title={url}>
                  {url.replace(/^https?:\/\//, "")}
                </span>
                <Button type="button" variant="secondary" size="sm" onClick={copy}>
                  {copied ? "Copied" : "Copy order link"}
                </Button>
              </div>
              <p className={s.caption}>
                <a href={url} target="_blank" rel="noreferrer" className={s.textBtn}>
                  Open customer portal ↗
                </a>{" "}
                · Anyone with this link can view the order
              </p>
              <span className="visually-hidden" role="status">
                {copied ? "Link copied to clipboard" : ""}
              </span>
            </>
          ) : (
            <div className={p.linkField}>
              <span className={s.caption}>For security, the link is only shown right after publishing.</span>
              <Button type="button" variant="secondary" size="sm" onClick={() => setRegen(true)}>
                Get a new link
              </Button>
            </div>
          )}
        </section>

        <section className={s.card} aria-labelledby="invite-title">
          <div className={s.sectionHead}>
            <h2 id="invite-title" className={s.garmentName}>
              Invitation email
            </h2>
            <Badge tone={invite.tone}>{invite.label}</Badge>
          </div>
          <p className={s.caption}>
            To <strong style={{ color: "var(--color-ink)", fontWeight: 500 }}>{fullName}</strong> &lt;{c.email}&gt;
          </p>
          {sendError && <Alert title="Invitation not delivered">{sendError}</Alert>}
          <TextArea label="Message" value={message} maxLength={1000} onChange={(e) => setMessage(e.target.value)} />
          <div className={s.toolbar}>
            <Button type="button" onClick={send} loading={sending} loadingLabel="Sending…" disabled={!url}>
              {order.invitation.status === "sent" ? "Resend invitation" : order.invitation.status === "failed" ? "Retry" : "Send invitation"}
            </Button>
            <span className={s.caption}>{url ? "No account or password needed." : "Get a new link first."}</span>
          </div>
        </section>

        <div className={flow.actions}>
          <ButtonLink href={`/orders?q=${encodeURIComponent(order.reference)}`} variant="secondary">
            View order
          </ButtonLink>
          <ButtonLink href="/orders/new" variant="ghost">
            Create another order
          </ButtonLink>
        </div>
      </main>

      <Modal
        open={regen}
        onClose={() => !regenerating && setRegen(false)}
        icon="/icons/info-circle.svg"
        title="Create a new customer link?"
        actions={
          <>
            <Button type="button" onClick={regenerate} loading={regenerating} loadingLabel="Creating…">
              Create new link
            </Button>
            <Button type="button" variant="secondary" onClick={() => setRegen(false)} disabled={regenerating}>
              Cancel
            </Button>
          </>
        }
      >
        <p>The link you shared before will stop working, and {c.first_name} will need the new one.</p>
      </Modal>
    </div>
  );
}
