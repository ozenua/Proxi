"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { api, ApiError } from "@/lib/api";
import { SECTIONS, sectionOf, type SectionKey, type SettingsData } from "@/lib/settings";
import { LoadError, Skeleton } from "../ws";
import s from "./settings.module.css";

type Ctx = {
  data: SettingsData;
  /** Replace one section's saved values after a successful save. */
  patch: <K extends keyof SettingsData>(key: K, value: SettingsData[K]) => void;
  reload: () => void;
  setDirty: (key: SectionKey, dirty: boolean, describe?: string) => void;
  dirty: Partial<Record<SectionKey, string>>;
};
const SettingsContext = createContext<Ctx | null>(null);

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error("useSettings must be used inside Settings");
  return ctx;
}

/**
 * Settings frame (Figma "Settings — …"): page header, then a menu on the left
 * on desktop, a section dropdown on tablet, and on mobile a list of sections
 * that each open their own page. Leaving a section with unsaved changes asks
 * first, whichever link is used.
 */
export function SettingsShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const current = sectionOf(pathname.split("/")[2]);
  const [data, setData] = useState<SettingsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirtyMap] = useState<Partial<Record<SectionKey, string>>>({});
  const [leaving, setLeaving] = useState<string | null>(null);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  const load = useCallback(() => {
    setError(null);
    api<SettingsData>("/settings")
      .then(setData)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Something went wrong."));
  }, []);
  useEffect(load, [load]);

  const patch = useCallback(<K extends keyof SettingsData>(key: K, value: SettingsData[K]) => setData((d) => (d ? { ...d, [key]: value } : d)), []);
  const setDirty = useCallback((key: SectionKey, isDirty: boolean, describe = "You have unsaved changes.") => {
    setDirtyMap((m) => {
      if (isDirty ? m[key] === describe : !(key in m)) return m;
      const next = { ...m };
      if (isDirty) next[key] = describe;
      else delete next[key];
      return next;
    });
  }, []);

  // Ask before leaving with unsaved changes: in-app links (captured) and closing the tab.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!Object.keys(dirtyRef.current).length || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname === location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      setLeaving(url.pathname + url.search);
    };
    const onUnload = (e: BeforeUnloadEvent) => {
      if (Object.keys(dirtyRef.current).length) e.preventDefault();
    };
    document.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, []);

  function leave() {
    const to = leaving!;
    setDirtyMap({});
    dirtyRef.current = {};
    setLeaving(null);
    router.push(to);
  }

  const reason = Object.values(dirty)[0];

  return (
    <div className={`${s.page} ${current ? s.inSection : s.atIndex}`}>
      <header className={s.header}>
        {current && (
          <Link href="/settings" className={s.back}>
            <span aria-hidden="true">‹</span> Settings
          </Link>
        )}
        <h1 className={s.title}>
          <span className={s.titleWide}>Settings</span>
          <span className={s.titleNarrow}>{current?.label ?? "Settings"}</span>
        </h1>
        <p className={s.lead}>Manage your account, business and workspace preferences.</p>
      </header>

      <div className={s.layout}>
        <nav className={s.nav} aria-label="Settings">
          <ul className={s.navList}>
            {SECTIONS.map((x) => (
              <li key={x.key}>
                <Link href={`/settings/${x.key}`} className={`${s.navItem} ${current?.key === x.key ? s.navActive : ""}`} aria-current={current?.key === x.key ? "page" : undefined}>
                  <Icon name={x.icon} size={18} />
                  <span className={s.navText}>
                    <span className={s.navLabel}>{x.label}</span>
                    <span className={s.navLead}>{x.lead}</span>
                  </span>
                  {dirty[x.key] && <span className={s.unsavedDot} role="img" aria-label="Unsaved changes" />}
                  <span className={s.chevron} aria-hidden="true">
                    ›
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className={s.picker}>
          <label className={s.pickerControl}>
            <span className="visually-hidden">Settings section</span>
            <select
              aria-label="Settings section"
              value={current?.key ?? "account"}
              onChange={(e) => {
                const to = `/settings/${e.target.value}`;
                if (Object.keys(dirty).length) setLeaving(to);
                else router.push(to);
              }}
            >
              {SECTIONS.map((x) => (
                <option key={x.key} value={x.key}>
                  {x.label}
                  {dirty[x.key] ? " •" : ""}
                </option>
              ))}
            </select>
            <Icon name="arrow-down" size={20} />
          </label>
        </div>

        <div className={s.content}>
          {error ? (
            <LoadError message={error} retry={load} title="We couldn’t load your settings" />
          ) : !data ? (
            <Skeleton rows={4} label="Loading settings" />
          ) : (
            <SettingsContext.Provider value={{ data, patch, reload: load, setDirty, dirty }}>{children}</SettingsContext.Provider>
          )}
        </div>
      </div>

      <Modal
        open={leaving !== null}
        onClose={() => setLeaving(null)}
        title="Leave without saving?"
        actions={
          <>
            <Button type="button" variant="secondary" onClick={() => setLeaving(null)}>
              Keep editing
            </Button>
            <Button type="button" variant="destructive" onClick={leave}>
              Discard changes
            </Button>
          </>
        }
      >
        {reason ?? "You have unsaved changes."} If you leave now, the change will be lost.
      </Modal>
    </div>
  );
}
