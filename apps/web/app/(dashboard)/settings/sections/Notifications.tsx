"use client";
import { Fragment } from "react";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { api } from "@/lib/api";
import type { NotificationKey, NotificationPrefs, Notifications as N } from "@/lib/settings";
import { SaveBar, Switch, useSectionForm } from "../parts";
import { useSettings } from "../SettingsShell";
import s from "../settings.module.css";

/** Defaults match the API (apps/api/src/settings/notifications.ts). */
const EMAIL_OFF: NotificationKey[] = ["comments", "order_created", "production", "payments", "collection"];

/** Settings → Notifications: events × In-app / Email (Figma "Settings — Notifications"). */
export function Notifications() {
  const { data, patch } = useSettings();
  const rows = data.notifications.rows;
  const form = useSectionForm<NotificationPrefs>("notifications", data.notifications.prefs, () => "You changed your notification settings.");
  const v = form.value;

  const all = (on: boolean) => form.setValue(Object.fromEntries(rows.map((r) => [r.key, r.locked ? v[r.key] : { in_app: on, email: on }])) as NotificationPrefs);
  const defaults = () => form.setValue(Object.fromEntries(rows.map((r) => [r.key, { in_app: true, email: !EMAIL_OFF.includes(r.key) }])) as NotificationPrefs);

  async function onSave() {
    await form.save(async (prefs) => {
      const next = await api<N>("/settings/notifications", { method: "PUT", body: { prefs } });
      patch("notifications", next);
      return next.prefs;
    }, "Notification settings saved.");
  }

  let group = "";
  return (
    <>
      <section className={`${s.card} ${s.tableCard}`} aria-labelledby="notif-title">
        <div className={s.tableHead}>
          <div className={s.cardHeading}>
            <h2 id="notif-title" className={s.cardTitle}>
              What we notify you about
            </h2>
            <p className={s.cardLead}>Changes apply to future notifications only.</p>
          </div>
          <span className={s.colHead} aria-hidden="true">
            In-app
          </span>
          <span className={s.colHead} aria-hidden="true">
            Email
          </span>
        </div>
        {rows.map((r) => {
          const header = r.group !== group ? r.group : null;
          group = r.group;
          return (
            <Fragment key={r.key}>
              {header && <p className={s.groupRow}>{header}</p>}
              <div className={s.notifRow}>
                <span className={s.notifLabel} id={`n-${r.key}`}>
                  {r.label}
                  {r.locked && (
                    <span className={s.locked}>
                      <Icon name="lock" size={14} /> Always on
                    </span>
                  )}
                </span>
                <span className={s.cell}>
                  <Switch hideLabel label={`${r.label}: in-app`} checked={v[r.key].in_app} disabled={r.locked} onChange={(on) => form.set(r.key, { ...v[r.key], in_app: on })} />
                </span>
                <span className={s.cell}>
                  <Switch hideLabel label={`${r.label}: email`} checked={v[r.key].email} disabled={r.locked} onChange={(on) => form.set(r.key, { ...v[r.key], email: on })} />
                </span>
              </div>
            </Fragment>
          );
        })}
      </section>
      <p className={s.hint}>In-app controls what counts as unread in Activity and the bell. Email covers what customers do in their portal.</p>
      <SaveBar
        form={form}
        onSave={onSave}
        extra={
          <>
            <Button type="button" variant="ghost" size="sm" onClick={() => all(true)}>
              Turn all on
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => all(false)}>
              Turn all off
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={defaults}>
              Restore defaults
            </Button>
          </>
        }
      />
    </>
  );
}
