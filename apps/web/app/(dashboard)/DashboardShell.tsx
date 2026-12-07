"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ButtonLink } from "@/components/ui/Button";
import { Icon, type IconName } from "@/components/ui/Icon";
import { ACTIVITY_READ_EVENT } from "@/lib/activity";
import { api } from "@/lib/api";
import { useDismiss } from "@/lib/useDismiss";
import { initials } from "@/lib/setup";
import { useWorkspace } from "./DashboardProvider";
import { usePolling } from "./ws";
import styles from "./dashboard.module.css";

const NAV: { href: string; label: string; icon: IconName }[] = [
  { href: "/overview", label: "Overview", icon: "home-2" },
  { href: "/orders", label: "Orders", icon: "bag-2" },
  { href: "/customers", label: "Customers", icon: "people" },
  { href: "/messages", label: "Messages", icon: "message-text" },
  { href: "/activity", label: "Activity", icon: "activity" },
  { href: "/settings", label: "Settings", icon: "setting-2" },
];
/** Mobile bottom tabs: Overview, Orders, Create, Messages, More (the rest). */
const MOBILE_TABS = ["/overview", "/orders", "/messages"];

/** Sidebar + main panel + global header (Figma ORD-00 frame). */
export function DashboardShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { business } = useWorkspace();
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [pathname]);
  const tabs = useRef<HTMLDivElement>(null);
  const closeMore = useCallback(() => setMore(false), []);
  useDismiss(more, closeMore, tabs);
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const name = business.display_name || business.name;
  // Unread customer messages + comments awaiting a reply, refreshed while visible.
  const [unread, setUnread] = useState(0);
  const loadUnread = useCallback(async () => {
    const t = await api<{ unread_conversations: number; comments_awaiting_reply: number }>("/conversations/unread");
    setUnread(t.unread_conversations + t.comments_awaiting_reply);
  }, []);
  useEffect(() => {
    void loadUnread().catch(() => undefined);
  }, [loadUnread, pathname]);
  usePolling(loadUnread, 30000);
  // Unread Activity for the bell; the Activity page announces reads.
  const [activity, setActivity] = useState(0);
  const loadActivity = useCallback(async () => setActivity((await api<{ unread: number }>("/activity/unread")).unread), []);
  useEffect(() => {
    void loadActivity().catch(() => undefined);
    const onRead = () => void loadActivity().catch(() => undefined);
    window.addEventListener(ACTIVITY_READ_EVENT, onRead);
    return () => window.removeEventListener(ACTIVITY_READ_EVENT, onRead);
  }, [loadActivity, pathname]);
  usePolling(loadActivity, 30000);

  return (
    <div className={styles.page}>
      <a href="#main" className={styles.skip}>
        Skip to content
      </a>
      <aside className={styles.sidebar}>
        <div className={styles.workspace}>
          <span className={styles.mark} style={business.brand_color ? { background: business.brand_color } : undefined}>
            {business.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={business.logo.url} alt="" />
            ) : (
              initials(name)
            )}
          </span>
          <span className={styles.workspaceText}>
            <span className={styles.workspaceName}>{name}</span>
            {business.category && <span className={styles.workspaceMeta}>{business.category}</span>}
          </span>
        </div>
        <nav aria-label="Primary">
          <ul className={styles.nav}>
            {NAV.map((item) => {
              const active = isActive(item.href);
              return (
                <li key={item.href}>
                  <Link href={item.href} className={`${styles.navItem} ${active ? styles.navActive : ""}`} aria-current={active ? "page" : undefined} title={item.label}>
                    <Icon name={item.icon} size={22} />
                    <span className={styles.navLabel}>{item.label}</span>
                    {item.href === "/messages" && unread > 0 && (
                      <span className={styles.navBadge} aria-label={`${unread} need attention`}>
                        {unread}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <p className={styles.logo}>Proxi</p>
      </aside>

      <div className={styles.main}>
        <header className={styles.header}>
          <Suspense fallback={<div className={styles.search} />}>
            <SearchBox />
          </Suspense>
          <span className={styles.spacer} />
          <Link href="/activity" className={styles.bell} aria-label={activity ? `Activity, ${activity} unread` : "Activity"}>
            <Icon name="notification" size={20} />
            {activity > 0 && <span className={styles.bellCount}>{activity > 99 ? "99+" : activity}</span>}
          </Link>
          <ButtonLink href="/orders/new" size="sm" className={styles.headerCreate}>
            Create order
          </ButtonLink>
          <ProfileMenu />
        </header>
        <main id="main" className={styles.content} tabIndex={-1}>
          {children}
        </main>
      </div>

      {/* Mobile bottom tabs (below 768px). */}
      <div ref={tabs}>
        <nav className={styles.tabbar} aria-label="Primary">
          {MOBILE_TABS.slice(0, 2).map((href) => (
            <MobileTab key={href} item={NAV.find((n) => n.href === href)!} active={isActive(href)} />
          ))}
          <Link href="/orders/new" className={`${styles.tab} ${pathname === "/orders/new" ? styles.tabActive : ""}`}>
            <span className={styles.tabCreate}>
              <Icon name="add" size={22} />
            </span>
            Create
          </Link>
          <MobileTab item={NAV.find((n) => n.href === "/messages")!} active={isActive("/messages")} count={unread} />
          <button type="button" className={`${styles.tab} ${more ? styles.tabActive : ""}`} aria-expanded={more} aria-controls="dashboard-more" onClick={() => setMore((v) => !v)}>
            <Icon name="more" size={22} />
            More
          </button>
        </nav>
        {more && (
          <div id="dashboard-more" className={styles.moreSheet}>
            {NAV.filter((n) => !MOBILE_TABS.includes(n.href)).map((item) => (
              <Link key={item.href} href={item.href} className={`${styles.moreItem} ${isActive(item.href) ? styles.navActive : ""}`}>
                <Icon name={item.icon} size={20} />
                {item.label}
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function MobileTab({ item, active, count = 0 }: { item: (typeof NAV)[number]; active: boolean; count?: number }) {
  return (
    <Link href={item.href} className={`${styles.tab} ${active ? styles.tabActive : ""}`} aria-current={active ? "page" : undefined}>
      <Icon name={item.icon} size={22} />
      {item.label}
      {count > 0 && (
        <span className={styles.tabCount} aria-label={`${count} need attention`}>
          {count}
        </span>
      )}
    </Link>
  );
}

/** Global search: submits to the orders list. */
function SearchBox() {
  const router = useRouter();
  const params = useSearchParams();
  const pathname = usePathname();
  const [q, setQ] = useState(pathname === "/orders" ? (params.get("q") ?? "") : "");

  // The box mirrors the orders search; elsewhere it starts empty.
  useEffect(() => {
    setQ(pathname === "/orders" ? (params.get("q") ?? "") : "");
  }, [pathname, params]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const query = q.trim();
    router.push(query ? `/orders?q=${encodeURIComponent(query)}` : "/orders");
  }

  return (
    <form role="search" onSubmit={onSubmit} className={styles.searchForm}>
      <label htmlFor="global-search" className="visually-hidden">
        Search orders and customers
      </label>
      <input
        id="global-search"
        type="search"
        className={styles.search}
        placeholder="Search orders, customers…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        autoComplete="off"
      />
    </form>
  );
}

function ProfileMenu() {
  const router = useRouter();
  const { user } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function logout() {
    setLeaving(true);
    await api("/auth/logout", { body: {} }).catch(() => undefined);
    router.replace("/login");
  }

  return (
    <div ref={ref} className={styles.profileWrap}>
      <button
        type="button"
        className={styles.profile}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account: ${user.first_name} ${user.last_name}`}
        onClick={() => setOpen((v) => !v)}
      >
        {user.photo_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.photo_url} alt="" className={styles.profilePhoto} />
        ) : (
          initials(`${user.first_name} ${user.last_name}`)
        )}
      </button>
      {open && (
        <div className={styles.menu} role="menu">
          <div className={styles.menuHeader}>
            <span className={styles.menuName}>
              {user.first_name} {user.last_name}
            </span>
            <span className={styles.menuEmail}>{user.email}</span>
          </div>
          <Link href="/settings" role="menuitem" className={styles.menuItem} onClick={() => setOpen(false)}>
            Settings
          </Link>
          <button type="button" role="menuitem" className={styles.menuItem} onClick={logout} disabled={leaving}>
            {leaving ? "Logging out…" : "Log out"}
          </button>
        </div>
      )}
    </div>
  );
}
