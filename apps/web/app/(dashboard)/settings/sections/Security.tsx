"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { FieldError } from "@/components/auth/AuthShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { PasswordStrength } from "@/components/ui/PasswordStrength";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import { api, ApiError } from "@/lib/api";
import { lastActive, longDate, type Session } from "@/lib/settings";
import { LoadError, Skeleton } from "../../ws";
import { Panel } from "../parts";
import { useSettings } from "../SettingsShell";
import s from "../settings.module.css";

/** Settings → Security (Figma "Settings — Security" and its confirmation dialogs). */
export function Security() {
  return (
    <>
      <PasswordCard />
      <SessionsCard />
      <EmailCard />
      <DangerZone />
    </>
  );
}

function PasswordCard() {
  const { data, patch, setDirty } = useSettings();
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const typed = Boolean(current || next || confirm);

  useEffect(() => setDirty("security", typed, "You started changing your password."), [typed, setDirty]);
  useEffect(() => () => setDirty("security", false), [setDirty]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setProblem(null);
    if (next !== confirm) return setErrors({ confirm: "The passwords don’t match." });
    setErrors({});
    setPending(true);
    try {
      const out = await api<{ password_changed_at: string }>("/settings/password", { body: { current_password: current, new_password: next } });
      patch("security", { ...data.security, password_changed_at: out.password_changed_at });
      setCurrent("");
      setNext("");
      setConfirm("");
      toast("Password updated. Other devices were signed out.");
    } catch (err) {
      if (err instanceof ApiError && err.code === "VALIDATION_ERROR") setErrors(err.fields);
      else setProblem(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Panel title="Password" lead={`Last changed ${longDate(data.security.password_changed_at)}.`}>
      <form className={s.stack} onSubmit={onSubmit} noValidate>
        {problem && <Alert title="We couldn’t update your password">{problem}</Alert>}
        <div>
          <TextField label="Current password" type="password" revealable autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} invalid={!!errors.current_password} errorId="cur-error" />
          <FieldError id="cur-error">{errors.current_password}</FieldError>
        </div>
        <div className={s.row2}>
          <div>
            <TextField label="New password" type="password" revealable autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} invalid={!!errors.new_password} errorId="new-error" aria-describedby="pw-rules" />
            <FieldError id="new-error">{errors.new_password}</FieldError>
          </div>
          <div>
            <TextField label="Confirm new password" type="password" revealable autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} invalid={!!errors.confirm} errorId="confirm-error" />
            <FieldError id="confirm-error">{errors.confirm}</FieldError>
          </div>
        </div>
        {next ? <PasswordStrength password={next} id="pw-rules" /> : <p className={s.hint} id="pw-rules">At least 8 characters, with a number, upper and lower case letters and a symbol.</p>}
        <div className={s.endRow}>
          <Button size="sm" disabled={!current || !next || !confirm} loading={pending} loadingLabel="Updating…">
            Update password
          </Button>
        </div>
      </form>
    </Panel>
  );
}

function SessionsCard() {
  const toast = useToast();
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Session | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => {
    setError(null);
    api<{ sessions: Session[] }>("/settings/sessions")
      .then((d) => setSessions([...d.sessions].sort((a, b) => Number(b.current) - Number(a.current))))
      .catch((err) => setError(err instanceof ApiError ? err.message : "Something went wrong."));
  };
  useEffect(load, []);

  async function run(fn: () => Promise<unknown>, message: string) {
    setBusy(true);
    try {
      await fn();
      toast(message);
      setConfirm(null);
      load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const others = sessions?.filter((x) => !x.current) ?? [];
  return (
    <Panel
      title="Where you’re signed in"
      action={
        others.length > 0 && (
          <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => run(() => api("/settings/sessions/revoke-others", { body: {} }), "Signed out of your other sessions.")}>
            Sign out other sessions
          </Button>
        )
      }
    >
      {error ? (
        <LoadError message={error} retry={load} />
      ) : !sessions ? (
        <Skeleton rows={2} label="Loading sessions" />
      ) : (
        <ul className={s.sessions}>
          {sessions.map((x) => (
            <li key={x.id} className={s.session}>
              <span className={s.deviceIcon}>
                <Icon name={x.kind === "mobile" ? "mobile" : "monitor"} size={20} />
              </span>
              <span className={s.sessionText}>
                <span className={s.sessionName}>
                  {x.device}
                  {x.current && <Badge tone="success">This device</Badge>}
                </span>
                <span className={s.sessionMeta}>{x.current ? "Active now" : lastActive(x.last_active_at)}</span>
              </span>
              {!x.current && (
                <Button type="button" variant="ghost" size="sm" onClick={() => setConfirm(x)} aria-label={`Sign out ${x.device}`}>
                  Sign out
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <Modal
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={`Sign out of ${confirm?.device ?? "this device"}?`}
        actions={
          <>
            <Button type="button" variant="secondary" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button type="button" loading={busy} loadingLabel="Signing out…" onClick={() => run(() => api(`/settings/sessions/${confirm!.id}/revoke`, { body: {} }), `Signed out of ${confirm!.device}.`)}>
              Sign out
            </Button>
          </>
        }
      >
        That device will need your password to sign in again.
      </Modal>
    </Panel>
  );
}

function EmailCard() {
  const { data } = useSettings();
  return (
    <section className={`${s.card} ${s.cardRow}`} aria-label="Email verification">
      <span className={s.verified}>
        <Icon name="tick-circle" size={20} />
      </span>
      <p className={s.sessionName}>{data.security.email} is verified</p>
      <Badge tone="success">Verified</Badge>
    </section>
  );
}

function DangerZone() {
  const router = useRouter();
  const toast = useToast();
  const { data } = useSettings();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const { business_name: name, active_orders: active } = data.security;

  async function deactivate() {
    setError(null);
    setPending(true);
    try {
      await api("/settings/deactivate", { body: { password } });
      toast(`${name} is deactivated. Sign in any time to reactivate it.`);
      router.replace("/login");
    } catch (err) {
      setPending(false);
      setError(err instanceof ApiError ? (err.fields.password ?? err.message) : "Something went wrong. Please try again.");
    }
  }

  return (
    <Panel tone="danger" title="Deactivate account" lead="Your workspace is paused and customer portal links stop working until you reactivate. Orders, designs, payment records and activity are kept.">
      <div>
        <Button type="button" variant="destructive" size="sm" onClick={() => setOpen(true)}>
          Deactivate account
        </Button>
      </div>
      <Modal
        open={open}
        onClose={() => (setOpen(false), setPassword(""), setError(null))}
        title={`Deactivate ${name}?`}
        tone="danger"
        actions={
          <>
            <Button type="button" variant="secondary" onClick={() => (setOpen(false), setPassword(""), setError(null))}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" disabled={!password} loading={pending} loadingLabel="Deactivating…" onClick={deactivate}>
              Deactivate account
            </Button>
          </>
        }
      >
        <p>This pauses your workspace and stops all customer access links.</p>
        <ul className={s.impact}>
          <li>
            {active} active order{active === 1 ? " is" : "s are"} paused — customers can’t open their portals
          </li>
          <li>Designs, attachments and payment records are kept</li>
          <li>Activity history is kept</li>
          <li>You can reactivate any time by signing in</li>
        </ul>
        <div className={s.modalField}>
          <TextField label="Password" type="password" revealable autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} invalid={!!error} errorId="deactivate-error" />
          <FieldError id="deactivate-error">{error}</FieldError>
        </div>
      </Modal>
    </Panel>
  );
}
