"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { FieldError } from "@/components/auth/AuthShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { emptyPhone, PhoneField, toPhone } from "@/components/ui/PhoneField";
import { TextArea } from "@/components/ui/TextArea";
import { TextField } from "@/components/ui/TextField";
import { Toggle } from "@/components/ui/Toggle";
import { api, ApiError, NETWORK_ERROR, type AuthResult } from "@/lib/api";
import { formatPhone, groupDigits, phoneError, type CustomerDetails, type ExistingCustomer, type OrderSummary, type Overview } from "@/lib/orders";
import { initials, type SetupState } from "@/lib/setup";
import type { DraftOrder } from "@/lib/order-flow";
import { continueTo } from "../[id]/useStepState";
import s from "./add-customer.module.css";

const STEPS = 7;
const LOCAL_KEY = "proxi.order-draft.customer";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

type PhoneValue = { dial: string; number: string };
type Fields = {
  first_name: string;
  last_name: string;
  email: string;
  phone: PhoneValue;
  same_as_phone: boolean;
  whatsapp: PhoneValue;
  notes: string;
};
type FieldKey = "first_name" | "last_name" | "email" | "phone" | "whatsapp" | "notes";
type Errors = Partial<Record<FieldKey, string>>;
type SaveState = "idle" | "pending" | "saved" | "saving" | "offline";

const EMPTY: Fields = { first_name: "", last_name: "", email: "", phone: emptyPhone(), same_as_phone: false, whatsapp: emptyPhone(), notes: "" };
const ORDER: FieldKey[] = ["first_name", "last_name", "email", "phone", "whatsapp", "notes"];

function validateField(key: FieldKey, f: Fields): string | undefined {
  switch (key) {
    case "first_name":
      return f.first_name.trim() ? undefined : "Enter the customer’s first name.";
    case "last_name":
      return f.last_name.trim() ? undefined : "Enter the customer’s last name.";
    case "email": {
      const v = f.email.trim();
      if (!v) return "Enter the customer’s email address.";
      return EMAIL.test(v) ? undefined : "Enter a valid email address, e.g. name@example.com";
    }
    case "phone":
      return phoneError(toPhone(f.phone), "phone number") ?? undefined;
    case "whatsapp":
      return f.same_as_phone ? undefined : (phoneError(toPhone(f.whatsapp), "WhatsApp number") ?? undefined);
    default:
      return undefined;
  }
}

function validateAll(f: Fields): Errors {
  const e: Errors = {};
  for (const key of ORDER) {
    const msg = validateField(key, f);
    if (msg) e[key] = msg;
  }
  return e;
}

function fromCustomer(c: CustomerDetails): Fields {
  const readable = (p: CustomerDetails["phone"]) => (p ? { dial: p.dial, number: groupDigits(p.number) } : null);
  c = { ...c, phone: readable(c.phone), whatsapp: readable(c.whatsapp) };
  const phone = c.phone ?? emptyPhone();
  const same = !!c.phone && !!c.whatsapp && c.phone.dial === c.whatsapp.dial && c.phone.number === c.whatsapp.number;
  return {
    first_name: c.first_name,
    last_name: c.last_name ?? "",
    email: c.email,
    phone,
    same_as_phone: same,
    whatsapp: same ? emptyPhone() : (c.whatsapp ?? emptyPhone()),
    notes: c.notes ?? "",
  };
}

/**
 * Step 1 of order creation — "Add customer" (Figma ORD-01). Focused layout:
 * workspace identity, 7-step progress, one form, one primary action.
 * Values are kept on this device as you type, so nothing is lost on a
 * failed save or back navigation.
 */
export function AddCustomer() {
  const router = useRouter();
  const params = useSearchParams();
  const draftId = params.get("draft");
  /** "Create order" from a customer profile preselects that customer (PRD §30). */
  const presetCustomerId = draftId ? null : params.get("customer");

  const [ready, setReady] = useState(false);
  const [workspaceName, setWorkspaceName] = useState("");
  const [firstCustomer, setFirstCustomer] = useState(false);
  const [draft, setDraft] = useState<{ reference: string } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [fields, setFields] = useState<Fields>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [linkedName, setLinkedName] = useState<string | null>(null);
  const [existing, setExisting] = useState<ExistingCustomer | null>(null);
  const [dismissedEmail, setDismissedEmail] = useState<string | null>(null);

  const [save, setSave] = useState<SaveState>("idle");
  const [submitting, setSubmitting] = useState<"continue" | "exit" | null>(null);
  const [networkError, setNetworkError] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const localKey = `${LOCAL_KEY}:${draftId ?? "new"}`;

  // ── Load workspace, the draft being resumed, or this device's copy ──
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [me, setup, overview] = await Promise.all([
          api<AuthResult>("/auth/me"),
          api<SetupState>("/workspace/setup"),
          api<Overview>("/overview"),
        ]);
        if (cancelled) return;
        setWorkspaceName(setup.business.display_name || me.business.name);
        setFirstCustomer(overview.customers === 0);

        let initial: Fields = EMPTY;
        if (draftId) {
          const res = await api<DraftOrder>(`/orders/${draftId}/draft`);
          setDraft({ reference: res.reference });
          initial = fromCustomer(res.customer);
          setCustomerId(res.customer.id);
        } else if (presetCustomerId) {
          const res = await api<{ customer: CustomerDetails }>(`/customers/${presetCustomerId}`);
          initial = fromCustomer(res.customer);
          setCustomerId(res.customer.id);
          setLinkedName([res.customer.first_name, res.customer.last_name].filter(Boolean).join(" "));
        }
        const local = presetCustomerId ? null : sessionStorage.getItem(`${LOCAL_KEY}:${draftId ?? "new"}`);
        if (local) {
          try {
            initial = { ...initial, ...(JSON.parse(local) as Partial<Fields>) };
            setSave("saved");
          } catch {
            /* ignore a corrupt copy */
          }
        }
        if (!cancelled) {
          setFields(initial);
          setReady(true);
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) return router.replace("/login");
        if (err instanceof ApiError && (err.status === 404 || err.status === 409)) {
          return setLoadError("This draft no longer exists or has already been published.");
        }
        setLoadError(err instanceof ApiError ? err.message : "Something went wrong.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [draftId, presetCustomerId, router]);

  // ── Keep a copy on this device as the designer types ──
  const update = useCallback(
    (patch: Partial<Fields>) => {
      setFields((prev) => {
        const next = { ...prev, ...patch };
        clearTimeout(timer.current);
        setSave("pending");
        timer.current = setTimeout(() => {
          sessionStorage.setItem(localKey, JSON.stringify(next));
          setSave((s) => (s === "offline" ? s : "saved"));
        }, 400);
        return next;
      });
    },
    [localKey],
  );
  useEffect(() => () => clearTimeout(timer.current), []);

  const setField = (key: FieldKey) => (value: string) => {
    update({ [key]: value } as Partial<Fields>);
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const blur = (key: FieldKey) => () => {
    const msg = validateField(key, fields);
    setErrors((e) => ({ ...e, [key]: msg }));
    if (key === "email" && !msg) void checkExisting();
  };

  // ── Duplicate check (email is normalised by the API) ──
  async function checkExisting() {
    const email = fields.email.trim().toLowerCase();
    if (draftId || customerId || !EMAIL.test(email) || email === dismissedEmail) return;
    try {
      const res = await api<{ customer: ExistingCustomer | null }>(`/customers/lookup?email=${encodeURIComponent(email)}`);
      setExisting(res.customer);
    } catch {
      /* the server repeats this check on Continue */
    }
  }

  function applyExisting(c: ExistingCustomer) {
    const filled = fromCustomer(c);
    update({
      ...filled,
      // Keep anything the designer typed that the profile doesn't have.
      phone: c.phone ? filled.phone : fields.phone,
      notes: c.notes ?? fields.notes,
    });
    setCustomerId(c.id);
    setLinkedName([c.first_name, c.last_name].filter(Boolean).join(" "));
    setExisting(null);
    setErrors({});
  }

  function createNewInstead() {
    setDismissedEmail(fields.email.trim().toLowerCase());
    setExisting(null);
  }

  // ── Save ──
  function payload() {
    const phone = toPhone(fields.phone);
    return {
      first_name: fields.first_name,
      last_name: fields.last_name,
      email: fields.email,
      phone,
      whatsapp: fields.same_as_phone ? phone : toPhone(fields.whatsapp),
      notes: fields.notes,
    };
  }

  async function persist(mode: "continue" | "exit") {
    setFormError(null);
    setNetworkError(false);
    const all = validateAll(fields);
    if (Object.values(all).some(Boolean)) {
      if (mode === "exit") {
        // Not ready for the server yet: keep this device's copy and leave.
        sessionStorage.setItem(localKey, JSON.stringify(fields));
        return router.push("/overview");
      }
      setErrors(all);
      return focusFirstError();
    }

    setSubmitting(mode);
    setSave("saving");
    try {
      let orderId = draftId;
      if (draftId) {
        await api(`/orders/${draftId}/draft/customer`, { method: "PUT", body: { customer: payload() } });
      } else {
        const res = await api<{ order: OrderSummary }>("/orders/drafts", {
          body: { customer: payload(), customer_id: customerId, allow_duplicate: dismissedEmail === fields.email.trim().toLowerCase() },
        });
        orderId = res.order.id;
      }
      sessionStorage.removeItem(localKey);
      router.push(mode === "exit" ? "/overview" : continueTo(orderId!, "details"));
    } catch (err) {
      setSubmitting(null);
      if (err instanceof ApiError && err.code === NETWORK_ERROR) {
        sessionStorage.setItem(localKey, JSON.stringify(fields));
        setSave("offline");
        setNetworkError(true);
        return;
      }
      setSave("saved");
      if (err instanceof ApiError && err.code === "CUSTOMER_EXISTS") {
        setExisting(err.details.customer as ExistingCustomer);
        requestAnimationFrame(() => document.getElementById("existing-customer")?.focus());
        return;
      }
      if (err instanceof ApiError && err.code === "VALIDATION_ERROR") {
        const mapped: Errors = {};
        for (const [k, v] of Object.entries(err.fields)) mapped[k.replace(/^customer\./, "") as FieldKey] = v;
        setErrors(mapped);
        return focusFirstError();
      }
      setFormError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void persist("continue");
  }

  if (loadError) {
    return (
      <div className={s.page}>
        <div className={s.content}>
          <Alert title="We couldn’t open this order">{loadError}</Alert>
          <div>
            <Button type="button" variant="secondary" onClick={() => router.push("/overview")}>
              Back to overview
            </Button>
          </div>
        </div>
      </div>
    );
  }
  if (!ready) return null;

  const hasErrors = Object.values(errors).some(Boolean);
  const busy = submitting !== null;
  const heading = draftId ? "Customer details" : firstCustomer ? "Add your first customer" : "Who is this order for?";
  const lead = draftId
    ? `Update ${fields.first_name || "your customer"}’s details for ${draft?.reference ?? "this order"}.`
    : firstCustomer
      ? "Let’s get your customer’s details so you can start creating their first order."
      : "Add the customer’s details. If they’ve ordered with you before, we’ll find their profile by email.";

  return (
    <div className={s.page}>
      <header className={s.topBar}>
        <div className={s.workspace}>
          <span className={s.logo}>Proxi</span>
          <span className={s.rule} aria-hidden="true" />
          <span className={s.workspaceName}>{workspaceName}</span>
        </div>
        <div className={s.right}>
          <div className={s.autosave} aria-live="polite">
            <Badge>Draft</Badge>
            <SaveStatus state={save} draft={draft} />
          </div>
          <Button type="button" variant="secondary" size="sm" onClick={() => persist("exit")} loading={submitting === "exit"} loadingLabel="Saving…" disabled={submitting === "continue"}>
            Save and exit
          </Button>
        </div>
      </header>

      <div className={s.progress}>
        <div className={s.progressLabels}>
          <span className={s.progressCurrent}>Step 1 of {STEPS} · Customer</span>
          <span className={s.progressNext}>Next: Order details</span>
        </div>
        <div className={s.bars} role="progressbar" aria-label="Order setup progress" aria-valuemin={1} aria-valuemax={STEPS} aria-valuenow={1} aria-valuetext={`Step 1 of ${STEPS}: Customer${hasErrors ? ", needs attention" : ""}`}>
          {Array.from({ length: STEPS }, (_, i) => (
            <span key={i} className={i === 0 ? (hasErrors ? s.barError : s.barCurrent) : s.bar} />
          ))}
        </div>
      </div>

      <form className={s.content} onSubmit={onSubmit} noValidate>
        <div className={s.header}>
          <h1 className={s.title}>{heading}</h1>
          <p className={s.lead}>{lead}</p>
        </div>

        {networkError && (
          <Alert title="Couldn’t save — check your connection">Nothing you entered is lost. Retry when you’re back online.</Alert>
        )}
        {formError && <Alert title="We couldn’t save this customer">{formError}</Alert>}

        <fieldset className={s.fields} disabled={busy}>
          <legend className="visually-hidden">Customer details</legend>
          <div className={s.row}>
            <div className={s.field}>
              <TextField label="First name" name="first_name" autoComplete="off" value={fields.first_name} onChange={(e) => setField("first_name")(e.target.value)} onBlur={blur("first_name")} invalid={!!errors.first_name} errorId="first-name-error" disabled={busy} />
              <FieldError id="first-name-error">{errors.first_name}</FieldError>
            </div>
            <div className={s.field}>
              <TextField label="Last name" name="last_name" autoComplete="off" value={fields.last_name} onChange={(e) => setField("last_name")(e.target.value)} onBlur={blur("last_name")} invalid={!!errors.last_name} errorId="last-name-error" disabled={busy} />
              <FieldError id="last-name-error">{errors.last_name}</FieldError>
            </div>
          </div>

          <div className={s.field}>
            <TextField
              label="Email address"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="off"
              spellCheck={false}
              value={fields.email}
              onChange={(e) => {
                setField("email")(e.target.value);
                if (customerId && !draftId) {
                  setCustomerId(null);
                  setLinkedName(null);
                }
                setExisting(null);
              }}
              onBlur={blur("email")}
              invalid={!!errors.email}
              errorId="email-error"
              disabled={busy}
            />
            <FieldError id="email-error">{errors.email}</FieldError>
            {existing && <ExistingCard customer={existing} onUse={() => applyExisting(existing)} onDismiss={createNewInstead} />}
            {linkedName && !draftId && (
              <p className={s.linked} role="status">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/user.svg" alt="" width={16} height={16} />
                Using {linkedName}’s existing profile.
                <button
                  type="button"
                  className={s.linkButton}
                  onClick={() => {
                    setCustomerId(null);
                    setLinkedName(null);
                    setDismissedEmail(fields.email.trim().toLowerCase());
                  }}
                >
                  Create a new customer instead
                </button>
              </p>
            )}
          </div>

          <div className={s.field}>
            <PhoneField label="Phone number (optional)" name="phone" value={fields.phone} onChange={(phone) => { update({ phone }); setErrors((e) => ({ ...e, phone: undefined })); }} onBlur={blur("phone")} invalid={!!errors.phone} errorId="phone-error" disabled={busy} />
            <FieldError id="phone-error">{errors.phone}</FieldError>
          </div>

          <Toggle label="WhatsApp is the same as phone number" checked={fields.same_as_phone} onChange={(same_as_phone) => { update({ same_as_phone }); setErrors((e) => ({ ...e, whatsapp: undefined })); }} disabled={busy} />

          {!fields.same_as_phone && (
            <div className={s.field}>
              <PhoneField label="WhatsApp number (optional)" name="whatsapp" value={fields.whatsapp} onChange={(whatsapp) => { update({ whatsapp }); setErrors((e) => ({ ...e, whatsapp: undefined })); }} onBlur={blur("whatsapp")} invalid={!!errors.whatsapp} errorId="whatsapp-error" disabled={busy} />
              <FieldError id="whatsapp-error">{errors.whatsapp}</FieldError>
            </div>
          )}

          <div className={s.field}>
            <TextArea label="Customer notes (optional)" name="notes" maxLength={2000} value={fields.notes} onChange={(e) => setField("notes")(e.target.value)} invalid={!!errors.notes} errorId="notes-error" aria-describedby="notes-private" />
            <FieldError id="notes-error">{errors.notes}</FieldError>
            <p id="notes-private" className={s.private}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icons/lock.svg" alt="" width={14} height={14} />
              Customer notes are private to your studio.
            </p>
          </div>
        </fieldset>

        <div>
          <Button loading={submitting === "continue"} loadingLabel="Saving…" disabled={submitting === "exit"}>
            {networkError ? "Retry" : "Continue to order details"}
          </Button>
        </div>
      </form>
    </div>
  );
}

function SaveStatus({ state, draft }: { state: SaveState; draft: { reference: string } | null }) {
  if (state === "offline") return <span className={s.offline}>Offline · kept on this device</span>;
  if (state === "saving" || state === "pending") return <span className={s.saveText}>Saving…</span>;
  if (state === "saved") return <span className={s.saveText}>Saved just now</span>;
  if (draft) return <span className={s.saveText}>Saved</span>;
  return <span className={s.saveText}>Not saved yet</span>;
}

function ExistingCard({ customer, onUse, onDismiss }: { customer: ExistingCustomer; onUse: () => void; onDismiss: () => void }) {
  const name = [customer.first_name, customer.last_name].filter(Boolean).join(" ");
  const meta = [
    customer.email,
    customer.phone && formatPhone(customer.phone),
    `${customer.order_count} past order${customer.order_count === 1 ? "" : "s"}`,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <section id="existing-customer" className={s.existing} tabIndex={-1} aria-labelledby="existing-title">
      <p id="existing-title" className={s.existingTitle}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/user.svg" alt="" width={16} height={16} />
        A customer with this email already exists
      </p>
      <div className={s.existingRow}>
        <span className={s.avatar} aria-hidden="true">
          {initials(name)}
        </span>
        <span className={s.existingText}>
          <span className={s.existingName}>{name}</span>
          <span className={s.existingMeta}>{meta}</span>
        </span>
      </div>
      <div className={s.existingActions}>
        <Button type="button" variant="secondary" onClick={onUse}>
          Use this customer
        </Button>
        <Button type="button" variant="ghost" onClick={onDismiss}>
          Create new instead
        </Button>
      </div>
    </section>
  );
}

function focusFirstError() {
  requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
}
