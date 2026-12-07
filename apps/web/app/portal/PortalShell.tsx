"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ButtonLink } from "@/components/ui/Button";
import { Icon, type IconName } from "@/components/ui/Icon";
import { NAV_SECTION, PORTAL_NAV } from "@/lib/portal";
import { initials } from "@/lib/setup";
import { useDismiss } from "@/lib/useDismiss";
import { usePortal } from "./PortalProvider";
import s from "./portal.module.css";

const MOBILE_PRIMARY = ["/portal", "/portal/designs", "/portal/production", "/portal/conversations"];
const MOBILE_LABEL: Record<string, string> = { "/portal": "Home", "/portal/conversations": "Messages" };
const MOBILE_ICON: Record<string, IconName> = { "/portal": "home-2", "/portal/designs": "brush", "/portal/production": "scissor", "/portal/conversations": "message-text" };

/** Customer portal frame (FE-02): sidebar on desktop, Home/Designs/Production/Messages/More on mobile. */
export function PortalShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { overview, preview } = usePortal();
  const { business, order, badges, sections } = overview;
  const shown = (href: string) => !NAV_SECTION[href] || sections[NAV_SECTION[href]!];
  const nav = PORTAL_NAV.filter((n) => shown(n.href));
  const primary = MOBILE_PRIMARY.filter(shown);
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [pathname]);
  const tabs = useRef<HTMLDivElement>(null);
  const closeMore = useCallback(() => setMore(false), []);
  useDismiss(more, closeMore, tabs);

  const active = (href: string) => (href === "/portal" ? pathname === "/portal" : pathname === href || pathname.startsWith(`${href}/`));
  const badge = (key: string | null) => (key ? badges[key as keyof typeof badges] : 0);

  return (
    <div className={s.page}>
      <a href="#portal-main" className={s.skip}>
        Skip to content
      </a>
      <aside className={s.sidebar}>
        <div className={s.brand}>
          <span className={s.mark} style={business.brand_color ? { background: business.brand_color } : undefined}>
            {business.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={business.logo_url} alt="" />
            ) : (
              initials(business.name)
            )}
          </span>
          <span className={s.brandText}>
            <span className={s.brandName}>{business.name}</span>
            {business.category && <span className={s.brandMeta}>{business.category}</span>}
          </span>
        </div>
        <div className={s.orderChip}>
          <span className={s.orderTitle}>{order.title ?? `Order ${order.reference}`}</span>
          <span className={s.orderMeta}>
            {order.reference} · {order.garment_count} garment{order.garment_count === 1 ? "" : "s"}
          </span>
        </div>
        <nav aria-label="Your order">
          <ul className={s.nav}>
            {nav.map((item) => {
              const n = badge(item.badge);
              return (
                <li key={item.href}>
                  <Link href={item.href} className={`${s.navItem} ${active(item.href) ? s.navActive : ""}`} aria-current={active(item.href) ? "page" : undefined}>
                    {item.label}
                    {n > 0 && (
                      <span className={s.count} aria-label={`${n} new`}>
                        {n}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className={s.sideFoot}>
          <ButtonLink href="/portal/conversations" variant="secondary" style={{ width: "100%" }}>
            Contact designer
          </ButtonLink>
          <p className={s.private}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/lock.svg" alt="" width={14} height={14} /> Private link · no account needed
          </p>
        </div>
      </aside>

      <main id="portal-main" className={s.main} tabIndex={-1}>
        {preview && (
          <p className={s.previewBanner} role="status">
            Preview — this is what your customer sees. Actions are turned off.
          </p>
        )}
        {children}
      </main>

      {/* Mobile navigation; Escape or a tap outside closes "More". */}
      <div ref={tabs}>
        <nav className={s.tabbar} aria-label="Your order">
          {primary.map((href) => {
            const item = PORTAL_NAV.find((n) => n.href === href)!;
            const n = badge(item.badge);
            return (
              <Link key={href} href={href} className={`${s.tab} ${active(href) ? s.tabActive : ""}`} aria-current={active(href) ? "page" : undefined}>
                <Icon name={MOBILE_ICON[href]} size={22} />
                {MOBILE_LABEL[href] ?? item.label}
                {n > 0 && <span className={s.tabCount}>{n}</span>}
              </Link>
            );
          })}
          <button type="button" className={`${s.tab} ${more ? s.tabActive : ""}`} aria-expanded={more} aria-controls="portal-more" onClick={() => setMore((v) => !v)}>
            <Icon name="more" size={22} />
            More
            {badges.adjustments > 0 && <span className={s.tabCount}>{badges.adjustments}</span>}
          </button>
        </nav>
        {more && (
          <div id="portal-more" className={s.moreSheet}>
            {nav
              .filter((n) => !MOBILE_PRIMARY.includes(n.href))
              .map((item) => (
                <Link key={item.href} href={item.href} className={`${s.moreItem} ${active(item.href) ? s.navActive : ""}`}>
                  {item.label}
                </Link>
              ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Serif page heading + subtitle used on every portal page. */
export function PortalHeader({ title, lead, action }: { title: ReactNode; lead?: ReactNode; action?: ReactNode }) {
  return (
    <header className={s.header}>
      <div>
        <h1 className={s.title}>{title}</h1>
        {lead && <p className={s.lead}>{lead}</p>}
      </div>
      {action}
    </header>
  );
}
