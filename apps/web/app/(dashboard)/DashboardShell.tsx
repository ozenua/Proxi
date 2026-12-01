"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ButtonLink } from "@/components/ui/Button";
import { api } from "@/lib/api";
import { initials } from "@/lib/setup";
import { useWorkspace } from "./DashboardProvider";
import styles from "./dashboard.module.css";

const NAV = [
  { href: "/overview", label: "Overview" },
  { href: "/orders", label: "Orders" },
  { href: "/customers", label: "Customers" },
  { href: "/activity", label: "Activity" },
  { href: "/settings", label: "Settings" },
];

/** Sidebar + main panel + global header (Figma ORD-00 frame). */
export function DashboardShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { business } = useWorkspace();
  const name = business.display_name || business.name;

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
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <li key={item.href}>
                  <Link href={item.href} className={`${styles.navItem} ${active ? styles.navActive : ""}`} aria-current={active ? "page" : undefined}>
                    <span className={styles.navDot} aria-hidden="true" />
                    {item.label}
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
          <button type="button" className={styles.iconButton} aria-label="Notifications (none yet)" disabled>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/notifications.svg" alt="" width={44} height={44} />
          </button>
          <ButtonLink href="/orders/new" size="sm">
            Create order
          </ButtonLink>
          <ProfileMenu />
        </header>
        <main id="main" className={styles.content} tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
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
        {initials(`${user.first_name} ${user.last_name}`)}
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
