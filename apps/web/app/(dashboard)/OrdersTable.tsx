"use client";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { resumeHref } from "@/lib/order-flow";
import { ORDER_STATUS_UI, orderTitle, timeAgo, type OrderSummary } from "@/lib/orders";
import styles from "./orders.module.css";

/** Orders list (no Figma frame yet — built from the dashboard's card, badge and type styles). */
export function OrdersTable({ orders, caption }: { orders: OrderSummary[]; caption: string }) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Order</th>
            <th scope="col">Customer</th>
            <th scope="col">Status</th>
            <th scope="col" className={styles.right}>
              Last updated
            </th>
          </tr>
        </thead>
        <tbody>
          {orders.map((order) => {
            const status = ORDER_STATUS_UI[order.status];
            return (
              <tr key={order.id}>
                <td>
                  <span className={styles.orderCell}>
                    {/* Drafts resume the creation flow; everything else opens the order workspace. */}
                    <Link href={order.status === "draft" ? resumeHref(order) : `/orders/${order.id}`} className={styles.orderLink}>
                      {orderTitle(order)}
                    </Link>
                    <span className={styles.reference}>
                      {order.reference}
                      {order.status === "draft" && ` · ${order.steps_done} of ${order.steps_total} steps`}
                    </span>
                  </span>
                </td>
                <td>
                  <span className={styles.customerCell}>
                    <Link href={`/customers/${order.customer.id}`} className={styles.customerName}>
                      {order.customer.name}
                    </Link>
                    <span className={styles.customerEmail}>{order.customer.email}</span>
                  </span>
                </td>
                <td>
                  <Badge tone={status.tone}>{status.label}</Badge>
                </td>
                <td className={styles.right}>
                  <time dateTime={order.updated_at} title={new Date(order.updated_at).toLocaleString()} className={styles.time}>
                    {timeAgo(order.updated_at)}
                  </time>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
