"use client";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { KebabMenu, Notice } from "@/components/ui/Controls";
import { Modal } from "@/components/ui/Modal";
import { api } from "@/lib/api";
import { formatDate, formatMoney, resumeHref } from "@/lib/order-flow";
import { formatPhone, ORDER_STATUS_UI, orderTitle } from "@/lib/orders";
import { initials } from "@/lib/setup";
import { customerName, type CustomerOrder, type CustomerProfile } from "@/lib/workspace";
import { Card, Empty, LoadError, PrivateTag, Skeleton, useAction, useLoad } from "../../ws";
import o from "../../orders.module.css";
import s from "../../workspace.module.css";
import { CustomerForm } from "../CustomerForm";

/**
 * Customer profile (PRD §18, WS-CUS-03…05): contact details and order
 * history. Orders open the same full order workspace. This is a studio
 * record — it doesn't mean the customer has a Proxi login.
 */
export function CustomerProfileView() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const tab = params.get("tab") === "orders" ? "orders" : "overview";
  const { data, setData, error, reload } = useLoad<{ customer: CustomerProfile }>(`/customers/${id}`);
  const [editing, setEditing] = useState(params.get("edit") === "1");
  const [confirm, setConfirm] = useState(false);
  const action = useAction();

  useEffect(() => {
    if (data) document.title = `${customerName(data.customer)} · Customers · Proxi`;
  }, [data]);

  if (error) {
    const missing = error.status === 404;
    return (
      <div className={s.stack}>
        <Link href="/customers" className={s.back}>
          ← Customers
        </Link>
        <LoadError title={missing ? "This customer isn’t available" : "We couldn’t load this customer"} message={missing ? "They may belong to another workspace, or the link is wrong." : error.message} retry={missing ? undefined : reload} />
      </div>
    );
  }
  if (!data) return <Skeleton rows={4} label="Loading customer" />;
  const c = data.customer;
  const archived = Boolean(c.archived_at);

  async function setArchived(next: boolean) {
    const out = await action.run(() => api<{ customer: CustomerProfile }>(`/customers/${c.id}/archive`, { body: { archived: next } }));
    if (out) {
      setData(out);
      setConfirm(false);
    }
  }

  const tabHref = (t: string) => (t === "overview" ? `/customers/${c.id}` : `/customers/${c.id}?tab=${t}`);

  return (
    <div>
      <nav aria-label="Breadcrumb">
        <ol className={s.crumbs}>
          <li>
            <Link href="/customers">Customers</Link>
          </li>
          <li aria-current="page">{customerName(c)}</li>
        </ol>
      </nav>
      <header className={s.header}>
        <div className={s.row} style={{ alignItems: "flex-start", gap: 16 }}>
          <span className={s.avatar} aria-hidden="true">
            {initials(customerName(c))}
          </span>
          <div>
            <div className={s.row}>
              <h1 className={s.title}>{customerName(c)}</h1>
              {archived && <Badge tone="neutral">Archived</Badge>}
            </div>
            <p className={s.meta}>
              <a href={`mailto:${c.email}`} className={s.link}>
                {c.email}
              </a>
              {c.phone && (
                <a href={`tel:${formatPhone(c.phone).replace(/\s/g, "")}`} className={s.link}>
                  {formatPhone(c.phone)}
                </a>
              )}
              <span>Added {formatDate(c.created_at.slice(0, 10))}</span>
              <span>
                {c.order_count} order{c.order_count === 1 ? "" : "s"}
              </span>
            </p>
          </div>
        </div>
        <div className={s.actions}>
          {!archived && <ButtonLink href={`/orders/new?customer=${c.id}`}>Create order</ButtonLink>}
          <Button variant="secondary" onClick={() => setEditing(true)}>
            Edit
          </Button>
          <KebabMenu
            label="More customer actions"
            items={[archived ? { label: "Restore customer", onSelect: () => void setArchived(false) } : { label: "Archive customer", onSelect: () => setConfirm(true), danger: true }]}
          />
        </div>
      </header>

      {action.error && !confirm && (
        <div className={s.readOnly}>
          <Notice tone="warning" title="That didn’t go through">
            {action.error}
          </Notice>
        </div>
      )}
      {archived && (
        <div className={s.readOnly}>
          <Notice tone="info" title="This customer is archived">
            They’re hidden from your customer list. Their orders, messages and payments are kept and still open from here.
          </Notice>
        </div>
      )}

      <nav aria-label="Customer sections">
        <ul className={s.tabs}>
          {[
            { id: "overview", label: "Overview" },
            { id: "orders", label: `Orders (${c.order_count})` },
          ].map((t) => (
            <li key={t.id}>
              <Link href={tabHref(t.id)} className={`${s.tab} ${tab === t.id ? s.tabActive : ""}`} aria-current={tab === t.id ? "page" : undefined} scroll={false}>
                {t.label}
              </Link>
            </li>
          ))}
        </ul>
        <div className={s.sectionSelect}>
          <label htmlFor="customer-tab" className="visually-hidden">
            Customer section
          </label>
          <select id="customer-tab" className={s.native} value={tab} onChange={(e) => router.push(tabHref(e.target.value))}>
            <option value="overview">Overview</option>
            <option value="orders">Orders ({c.order_count})</option>
          </select>
        </div>
      </nav>

      {tab === "overview" ? (
        <div className={s.grid}>
          <div className={s.stack}>
            <Card title={`Open orders (${c.open_order_count})`} id="open" action={c.order_count > 0 && <Link href={tabHref("orders")} className={s.link}>All orders</Link>}>
              {c.open_orders.length ? (
                <ul className={s.list}>
                  {c.open_orders.map((ord) => (
                    <li key={ord.id} className={s.listItem}>
                      <Link href={ord.status === "draft" ? resumeHref(ord) : `/orders/${ord.id}`} className={s.rowLink}>
                        <span className={s.listBody}>
                          <span className={s.listTitle}>{orderTitle(ord)}</span>
                          <span className={s.small}>
                            {ord.reference}
                            {ord.expected_completion ? ` · due ${formatDate(ord.expected_completion)}` : ""}
                          </span>
                        </span>
                        <Badge tone={ORDER_STATUS_UI[ord.status].tone}>{ORDER_STATUS_UI[ord.status].label}</Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty title={c.order_count ? "No open orders" : "No orders yet"} action={!archived && <ButtonLink href={`/orders/new?customer=${c.id}`} size="sm">Create order</ButtonLink>}>
                  {c.order_count ? "Everything for this customer is completed or archived." : `Start ${c.first_name}’s first order with their details already filled in.`}
                </Empty>
              )}
            </Card>
          </div>
          <div className={s.stack}>
            <Card title="Contact" id="contact">
              <dl className={s.dl}>
                <dt>Email</dt>
                <dd>{c.email}</dd>
                <dt>Phone</dt>
                <dd>{c.phone ? formatPhone(c.phone) : "—"}</dd>
                <dt>WhatsApp</dt>
                <dd>{c.whatsapp ? formatPhone(c.whatsapp) : "—"}</dd>
                <dt>Added</dt>
                <dd>{formatDate(c.created_at.slice(0, 10))}</dd>
                {c.latest_order && (
                  <>
                    <dt>Latest order</dt>
                    <dd>
                      <Link href={c.latest_order.status === "draft" ? resumeHref({ id: c.latest_order.id, steps_done: 1 }) : `/orders/${c.latest_order.id}`} className={s.link}>
                        {c.latest_order.reference}
                      </Link>{" "}
                      · {formatDate(c.latest_order.created_at.slice(0, 10))}
                    </dd>
                  </>
                )}
              </dl>
            </Card>
            <Card
              title={
                <span className={s.row}>
                  Private note <PrivateTag />
                </span>
              }
              id="note"
              action={
                <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
                  Edit
                </Button>
              }
            >
              {c.notes ? <p className={s.note}>{c.notes}</p> : <p className={s.muted}>No note. Only your studio can see notes here; they never appear in the customer’s portal.</p>}
            </Card>
          </div>
        </div>
      ) : (
        <CustomerOrders customer={c} />
      )}

      <CustomerForm
        open={editing}
        customer={c}
        onClose={() => setEditing(false)}
        onSaved={(next) => {
          setData({ customer: next });
          setEditing(false);
        }}
      />
      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        tone="danger"
        title={`Archive ${c.first_name}?`}
        actions={
          <>
            <Button variant="secondary" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button variant="destructive" loading={action.busy} loadingLabel="Archiving…" onClick={() => void setArchived(true)}>
              Archive customer
            </Button>
          </>
        }
      >
        {c.open_order_count > 0
          ? `${c.first_name} has ${c.open_order_count} open order${c.open_order_count === 1 ? "" : "s"}. Complete or archive ${c.open_order_count === 1 ? "it" : "them"} before archiving the customer.`
          : "They’ll be hidden from your customer list. Their orders, messages, files and payments are kept, and you can restore them any time."}
        {action.error && <span className={s.fieldError}> {action.error}</span>}
      </Modal>
    </div>
  );
}

function CustomerOrders({ customer }: { customer: CustomerProfile }) {
  const [page, setPage] = useState(1);
  const { data, error, reload } = useLoad<{ orders: CustomerOrder[]; page: number; page_size: number; total: number }>(`/customers/${customer.id}/orders?page=${page}`);
  if (error) return <LoadError message={error.message} retry={reload} />;
  if (!data) return <Skeleton rows={3} label="Loading orders" />;
  if (!data.orders.length) {
    return (
      <Card>
        <Empty title="No orders yet" action={!customer.archived_at && <ButtonLink href={`/orders/new?customer=${customer.id}`} size="sm">Create order</ButtonLink>} />
      </Card>
    );
  }
  const pages = Math.max(1, Math.ceil(data.total / data.page_size));
  return (
    <>
      <div className={`${o.tableWrap} ${s.tableDesktop}`}>
        <table className={o.table}>
          <caption className="visually-hidden">Orders for {customerName(customer)}, newest first</caption>
          <thead>
            <tr>
              <th scope="col">Order</th>
              <th scope="col">Garments</th>
              <th scope="col">Status</th>
              <th scope="col">Due</th>
              <th scope="col" className={o.right}>
                Total / balance
              </th>
              <th scope="col" className={o.right}>
                Updated
              </th>
            </tr>
          </thead>
          <tbody>
            {data.orders.map((ord) => (
              <tr key={ord.id}>
                <td>
                  <span className={o.orderCell}>
                    <Link href={ord.status === "draft" ? resumeHref(ord) : `/orders/${ord.id}`} className={o.orderLink}>
                      {orderTitle(ord)}
                    </Link>
                    <span className={o.reference}>
                      {ord.reference} · {formatDate(ord.created_at.slice(0, 10))}
                    </span>
                  </span>
                </td>
                <td className={o.time} title={ord.garments.join(", ")}>
                  {ord.garment_count} garment{ord.garment_count === 1 ? "" : "s"}
                </td>
                <td>
                  <Badge tone={ORDER_STATUS_UI[ord.status].tone}>{ORDER_STATUS_UI[ord.status].label}</Badge>
                </td>
                <td className={o.time}>{ord.expected_completion ? formatDate(ord.expected_completion) : "—"}</td>
                <td className={`${o.right} ${s.money}`}>
                  {formatMoney(ord.payments.total, ord.currency)}
                  {ord.payments.balance != null && <span className={o.reference} style={{ display: "block" }}>{formatMoney(ord.payments.balance, ord.currency)} due</span>}
                </td>
                <td className={`${o.right} ${o.time}`}>{formatDate(ord.updated_at.slice(0, 10))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className={s.mobileCards} style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {data.orders.map((ord) => (
          <li key={ord.id}>
            <Link href={ord.status === "draft" ? resumeHref(ord) : `/orders/${ord.id}`} className={s.customerCard}>
              <span className={s.rowBetween}>
                <span className={s.listTitle}>{orderTitle(ord)}</span>
                <Badge tone={ORDER_STATUS_UI[ord.status].tone}>{ORDER_STATUS_UI[ord.status].label}</Badge>
              </span>
              <span className={s.small}>
                {ord.reference} · {ord.garment_count} garment{ord.garment_count === 1 ? "" : "s"} · {formatMoney(ord.payments.total, ord.currency)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {pages > 1 && (
        <div className={o.pager}>
          <span>
            Page {data.page} of {pages}
          </span>
          <span className={o.pagerLinks}>
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Previous
            </Button>
            <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>
              Next
            </Button>
          </span>
        </div>
      )}
    </>
  );
}
