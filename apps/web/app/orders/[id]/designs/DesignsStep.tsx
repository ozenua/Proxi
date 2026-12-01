"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { FlowActions, FlowShell } from "@/components/order-flow/FlowShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { ChoiceCards, Segmented } from "@/components/ui/Controls";
import { Drawer } from "@/components/ui/Drawer";
import { Select } from "@/components/ui/Select";
import { TextArea } from "@/components/ui/TextArea";
import { TextField } from "@/components/ui/TextField";
import { Toggle } from "@/components/ui/Toggle";
import { api, ApiError } from "@/lib/api";
import { FABRIC_SOURCES, FABRIC_STATUSES, stepHref, type DraftOrder, type OrderFile } from "@/lib/order-flow";
import { formatBytes } from "@/lib/setup";
import { timeAgo } from "@/lib/orders";
import { useDraft } from "../OrderDraftProvider";
import { continueTo, useStepState } from "../useStepState";
import s from "../steps.module.css";

const ACCEPT = ["image/png", "image/jpeg", "image/webp", "application/pdf"];
const MAX = 10 * 1024 * 1024;

type Upload = { id: string; file: File; garmentId: string | null; progress: number; error: string | null };
type Fabric = { source: string; type: string; colour: string; pattern: string; quantity: string; status: string; notes: string };
type State = { scope: string; fabricOpen: boolean; fabric: Fabric };

const emptyFabric: Fabric = { source: "", type: "", colour: "", pattern: "", quantity: "", status: "", notes: "" };

/** Upload with progress (fetch can't report upload progress). */
function uploadFile(url: string, file: File, onProgress: (p: number) => void): Promise<{ file: OrderFile }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(url.includes("/content") ? "PUT" : "POST", url);
    xhr.withCredentials = true;
    xhr.setRequestHeader("Content-Type", file.type);
    xhr.setRequestHeader("X-File-Name", encodeURIComponent(file.name));
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      const json = (() => {
        try {
          return JSON.parse(xhr.responseText);
        } catch {
          return null;
        }
      })();
      if (xhr.status >= 200 && xhr.status < 300 && json?.data) resolve(json.data);
      else reject(new ApiError(xhr.status, json?.error?.code ?? "UPLOAD_FAILED", json?.error?.message ?? "Upload failed."));
    };
    xhr.onerror = () => reject(new ApiError(0, "NETWORK_ERROR", "Upload failed — check your connection."));
    xhr.send(file);
  });
}

/** Step 4 — design references & fabric (Figma ORD-04). */
export function DesignsStep() {
  const router = useRouter();
  const { order, setOrder, workspaceName, save, run, setSave } = useDraft();
  const name = order.customer.first_name;
  const [st, update, clear] = useStepState<State>("designs", () => ({
    scope: "all",
    fabricOpen: !!order.fabric,
    fabric: order.fabric
      ? { source: order.fabric.source, type: order.fabric.type ?? "", colour: order.fabric.colour ?? "", pattern: order.fabric.pattern ?? "", quantity: order.fabric.quantity ?? "", status: order.fabric.status ?? "", notes: order.fabric.notes ?? "" }
      : emptyFabric,
  }));
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [selected, setSelected] = useState<OrderFile | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState<"continue" | "exit" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [fabricError, setFabricError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const orderRef = useRef(order);
  orderRef.current = order;
  const set = (patch: Partial<State>) => update((p) => ({ ...p, ...patch }));
  const setFabric = (patch: Partial<Fabric>) => update((p) => ({ ...p, fabric: { ...p.fabric, ...patch } }));

  const garmentScope = st.scope === "all" ? null : st.scope;
  const inScope = (f: { garment_id: string | null } | Upload) => !garmentScope || ("garmentId" in f ? f.garmentId : f.garment_id) === garmentScope;
  const images = order.files.filter((f) => f.kind === "image" && inScope(f));
  const docs = order.files.filter((f) => f.kind === "document" && inScope(f));
  const pending = uploads.filter(inScope);

  function addFiles(list: FileList | File[]) {
    setFormError(null);
    for (const file of Array.from(list)) {
      if (!ACCEPT.includes(file.type)) {
        setFormError(`“${file.name}” isn’t supported. Upload PNG, JPG, WebP or PDF files.`);
        continue;
      }
      if (file.size > MAX) {
        setFormError(`“${file.name}” is ${formatBytes(file.size)}. Files can be up to 10 MB.`);
        continue;
      }
      const up: Upload = { id: `${Date.now()}-${Math.random()}`, file, garmentId: garmentScope, progress: 0, error: null };
      setUploads((u) => [...u, up]);
      void start(up);
    }
  }

  async function start(up: Upload) {
    setUploads((u) => u.map((x) => (x.id === up.id ? { ...x, progress: 0, error: null } : x)));
    const qs = up.garmentId ? `?garment_id=${encodeURIComponent(up.garmentId)}` : "";
    try {
      const { file } = await uploadFile(`/api/v1/orders/${order.id}/files${qs}`, up.file, (progress) => setUploads((u) => u.map((x) => (x.id === up.id ? { ...x, progress } : x))));
      setUploads((u) => u.filter((x) => x.id !== up.id));
      setOrder({ ...orderRef.current, files: [...orderRef.current.files, file] });
      setSave("saved");
    } catch (err) {
      setUploads((u) => u.map((x) => (x.id === up.id ? { ...x, error: err instanceof ApiError ? err.message : "Upload failed." } : x)));
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  }
  const dropProps = {
    onDragOver: (e: DragEvent) => (e.preventDefault(), setDragging(true)),
    onDragLeave: () => setDragging(false),
    onDrop,
  };

  function replaceFile(updated: OrderFile) {
    setOrder({ ...orderRef.current, files: orderRef.current.files.map((f) => (f.id === updated.id ? updated : f)) });
  }

  async function quickVisibility(file: OrderFile, visibility: "customer" | "business") {
    const res = await run(() => api<{ file: OrderFile }>(`/orders/${order.id}/files/${file.id}`, { method: "PATCH", body: { visibility } }));
    if (res.ok) replaceFile(res.data.file);
  }

  async function removeFile(file: OrderFile) {
    const res = await run(() => api(`/orders/${order.id}/files/${file.id}`, { method: "DELETE" }));
    if (res.ok) setOrder({ ...orderRef.current, files: orderRef.current.files.filter((f) => f.id !== file.id) });
  }

  async function persist(): Promise<boolean> {
    setFormError(null);
    setFabricError(null);
    if (uploads.some((u) => !u.error)) {
      setFormError("Wait for uploads to finish before continuing.");
      return false;
    }
    if (st.fabricOpen && !st.fabric.source) {
      setFabricError("Choose where the fabric comes from, or remove fabric details.");
      return false;
    }
    const f = st.fabric;
    const fabric = st.fabricOpen ? { source: f.source, type: f.type, colour: f.colour, pattern: f.pattern, quantity: f.quantity, status: f.status || null, notes: f.notes } : null;
    const res = await run(() => api<DraftOrder>(`/orders/${order.id}/draft/fabric`, { method: "PUT", body: { fabric } }));
    if (!res.ok) {
      setFormError(res.error.message);
      return false;
    }
    clear();
    setOrder(res.data);
    return true;
  }

  async function onContinue(e: FormEvent) {
    e.preventDefault();
    setBusy("continue");
    if (await persist()) router.push(continueTo(order.id, "production"));
    else setBusy(null);
  }

  async function saveAndExit() {
    setBusy("exit");
    await persist();
    router.push("/overview");
  }

  const garmentOptions = [{ value: "all", label: "All garments" }, ...order.garments.filter((g) => g.id).map((g) => ({ value: g.id!, label: g.name }))];
  const total = order.files.length;

  return (
    <FlowShell
      step={4}
      width={760}
      workspaceName={workspaceName}
      save={save}
      onSaveAndExit={saveAndExit}
      exiting={busy === "exit"}
      title="Add design references."
      lead={`Upload sketches, inspiration and photos for each garment. Choose what ${name} can see.`}
    >
      <form className={s.stack} onSubmit={onContinue} noValidate>
        {formError && <Alert title="Something needs attention">{formError}</Alert>}

        <div className={s.sectionHead}>
          <h2 className={s.sectionTitle}>
            Design references <span className={s.countBadge}>{total}</span>
          </h2>
          <div style={{ width: 280 }}>
            <Select label="Garment" value={st.scope} options={garmentOptions} onChange={(scope) => set({ scope })} />
          </div>
        </div>

        <div className={s.refGrid}>
          {images.map((f) => (
            <button key={f.id} type="button" className={s.refCard} onClick={() => setSelected(f)} aria-label={`${f.title}, ${f.visibility === "customer" ? "customer visible" : "business only"}. Open details`}>
              <span className={s.refThumb}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={f.url} alt="" loading="lazy" />
                <span className={s.refVersion}>v{f.version}</span>
              </span>
              <span className={s.refTitle}>{f.title}</span>
              <span className={s.refMeta}>
                {f.visibility === "customer" ? "Customer visible" : "Business only"}
                {f.approval_requested && " · approval requested"}
              </span>
            </button>
          ))}
          {pending
            .filter((u) => u.file.type !== "application/pdf")
            .map((u) => (
              <div key={u.id} className={s.refCard}>
                <span className={`${s.refThumb} ${u.error ? s.refFailed : ""}`}>
                  {!u.error && (
                    <span className={s.refProgress} role="progressbar" aria-label={`Uploading ${u.file.name}`} aria-valuenow={u.progress} aria-valuemin={0} aria-valuemax={100}>
                      <span style={{ width: `${u.progress}%` }} />
                    </span>
                  )}
                  {u.error && <span className={s.error}>!</span>}
                </span>
                <span className={s.refTitle}>{u.file.name.replace(/\.[a-z0-9]+$/i, "")}</span>
                {u.error ? (
                  <span className={s.refMeta} style={{ color: "var(--color-danger-text)" }}>
                    Upload failed ·{" "}
                    <button type="button" className={s.textBtn} onClick={() => start(u)}>
                      Retry
                    </button>
                  </span>
                ) : (
                  <span className={s.refMeta}>Uploading {u.progress}%</span>
                )}
              </div>
            ))}
          <button type="button" className={`${s.refAdd} ${dragging ? s.dropping : ""}`} onClick={() => picker.current?.click()} {...dropProps}>
            <span aria-hidden="true" style={{ fontSize: 20 }}>
              +
            </span>
            Add reference
          </button>
        </div>

        {(docs.length > 0 || pending.some((u) => u.file.type === "application/pdf")) && (
          <div className={s.stack} style={{ gap: 10 }}>
            <h3 className={s.garmentName}>Documents</h3>
            {docs.map((f) => (
              <div key={f.id} className={s.docRow}>
                <span className={s.docIcon} aria-hidden="true">
                  PDF
                </span>
                <span className={s.docText}>
                  <a href={f.url} target="_blank" rel="noreferrer" className={s.garmentName} style={{ textDecoration: "none" }}>
                    {f.file_name}
                  </a>
                  <span className={s.caption}>{formatBytes(f.size)} · PDF</span>
                </span>
                <Segmented label={`Who can see ${f.file_name}`} size="sm" value={f.visibility} onChange={(v) => quickVisibility(f, v)} options={[{ value: "customer", label: "Customer" }, { value: "business", label: "Business" }]} />
                <button type="button" className={s.iconBtn} onClick={() => removeFile(f)} aria-label={`Remove ${f.file_name}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/trash.svg" alt="" width={18} height={18} />
                </button>
              </div>
            ))}
            {pending
              .filter((u) => u.file.type === "application/pdf")
              .map((u) => (
                <div key={u.id} className={s.docRow}>
                  <span className={s.docIcon} aria-hidden="true">
                    PDF
                  </span>
                  <span className={s.docText}>
                    <span className={s.garmentName}>{u.file.name}</span>
                    <span className={s.caption}>{u.error ? u.error : `Uploading ${u.progress}%`}</span>
                  </span>
                  {u.error && (
                    <button type="button" className={s.textBtn} onClick={() => start(u)}>
                      Retry
                    </button>
                  )}
                </div>
              ))}
          </div>
        )}

        <button type="button" className={`${s.drop} ${dragging ? s.dropping : ""}`} onClick={() => picker.current?.click()} {...dropProps}>
          <span className={s.docIcon} aria-hidden="true">
            ↑
          </span>
          <span className={s.docText}>
            <span className={s.dropTitle}>Drop more images or documents, or browse</span>
            <span className={s.caption}>Sketches · inspiration · customer photos · final designs · PDF · up to 10 MB each</span>
          </span>
        </button>
        <input ref={picker} type="file" accept={ACCEPT.join(",")} multiple hidden onChange={(e) => (e.target.files && addFiles(e.target.files), (e.target.value = ""))} />

        {st.fabricOpen ? (
          <section className={s.card} aria-labelledby="fabric-title">
            <div className={s.sectionHead}>
              <h2 id="fabric-title" className={s.garmentName} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                Fabric details <Badge>Optional</Badge>
              </h2>
              <button type="button" className={s.textBtn} onClick={() => set({ fabricOpen: false, fabric: emptyFabric })}>
                Remove fabric details
              </button>
            </div>
            <p className={s.caption}>Fabric source</p>
            <ChoiceCards name="fabric-source" label="Fabric source" columns={2} value={st.fabric.source || null} onChange={(source) => (setFabric({ source }), setFabricError(null))} choices={FABRIC_SOURCES.map((f) => ({ value: f.value, title: f.title, body: f.value === "customer" ? `${name} brings the fabric` : f.body }))} />
            {fabricError && <p className={s.error}>{fabricError}</p>}
            <div className={s.row}>
              <TextField label="Fabric type" value={st.fabric.type} maxLength={80} onChange={(e) => setFabric({ type: e.target.value })} />
              <TextField label="Colour" value={st.fabric.colour} maxLength={60} onChange={(e) => setFabric({ colour: e.target.value })} />
            </div>
            <div className={s.row}>
              <TextField label="Pattern (optional)" value={st.fabric.pattern} maxLength={60} onChange={(e) => setFabric({ pattern: e.target.value })} />
              <TextField label="Quantity (e.g. 5 yards)" value={st.fabric.quantity} maxLength={40} onChange={(e) => setFabric({ quantity: e.target.value })} />
            </div>
            <Select label="Fabric status" value={st.fabric.status || null} options={FABRIC_STATUSES.map((f) => ({ value: f.value, label: f.label }))} onChange={(status) => setFabric({ status })} />
            <div className={s.statusChips} aria-hidden="true">
              {FABRIC_STATUSES.map((f) => (
                <Badge key={f.value} tone={f.tone}>
                  {f.label}
                </Badge>
              ))}
            </div>
            <TextArea label="Fabric notes (optional)" value={st.fabric.notes} maxLength={1000} onChange={(e) => setFabric({ notes: e.target.value })} />
          </section>
        ) : (
          <div className={`${s.card} ${s.cardTight}`} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <span className={s.docText}>
              <span className={s.garmentName}>Fabric details</span>
              <span className={s.caption}>Optional · source, type, colour, quantity and status</span>
            </span>
            <Button type="button" variant="secondary" size="sm" onClick={() => set({ fabricOpen: true })}>
              Add fabric
            </Button>
          </div>
        )}

        <FlowActions>
          <ButtonLink href={stepHref(order.id, "measurements")} variant="secondary">
            Back
          </ButtonLink>
          <Button loading={busy === "continue"} loadingLabel="Saving…" disabled={busy === "exit"}>
            Continue
          </Button>
        </FlowActions>
      </form>

      <ReferenceDrawer orderId={order.id} customerName={name} file={selected} onClose={() => setSelected(null)} onSaved={replaceFile} onRemoved={(f) => setOrder({ ...orderRef.current, files: orderRef.current.files.filter((x) => x.id !== f.id) })} />
    </FlowShell>
  );
}

function ReferenceDrawer({ orderId, customerName, file, onClose, onSaved, onRemoved }: { orderId: string; customerName: string; file: OrderFile | null; onClose: () => void; onSaved: (f: OrderFile) => void; onRemoved: (f: OrderFile) => void }) {
  const [form, setForm] = useState({ title: "", description: "", visibility: "customer" as "customer" | "business", approval: false });
  const [busy, setBusy] = useState<"save" | "remove" | "version" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState<OrderFile | null>(file);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setCurrent(file);
    setError(null);
    if (file) setForm({ title: file.title, description: file.description ?? "", visibility: file.visibility, approval: file.approval_requested });
  }, [file]);

  async function onSave() {
    if (!current) return;
    if (!form.title.trim()) return setError("Enter a title.");
    setBusy("save");
    try {
      const res = await api<{ file: OrderFile }>(`/orders/${orderId}/files/${current.id}`, {
        method: "PATCH",
        body: { title: form.title, description: form.description || null, visibility: form.visibility, approval_requested: form.approval },
      });
      onSaved(res.file);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn’t save.");
    } finally {
      setBusy(null);
    }
  }

  async function onRemove() {
    if (!current) return;
    setBusy("remove");
    try {
      await api(`/orders/${orderId}/files/${current.id}`, { method: "DELETE" });
      onRemoved(current);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn’t remove.");
    } finally {
      setBusy(null);
    }
  }

  async function newVersion(f: File) {
    if (!current) return;
    if (!ACCEPT.includes(f.type) || f.size > MAX) return setError("Upload a PNG, JPG, WebP or PDF up to 10 MB.");
    setBusy("version");
    try {
      const { file: updated } = await uploadFile(`/api/v1/orders/${orderId}/files/${current.id}/content`, f, () => undefined);
      setCurrent(updated);
      onSaved(updated);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Upload failed.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Drawer open={!!file} onClose={onClose} title="Reference details">
      {current && (
        <>
          <div className={s.preview}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={current.url} alt={current.title} />
          </div>
          <div className={s.sectionHead}>
            <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <Badge>Version {current.version}</Badge>
              <span className={s.caption}>Uploaded {timeAgo(current.updated_at)}</span>
            </span>
            <button type="button" className={s.textBtn} onClick={() => picker.current?.click()} disabled={!!busy}>
              {busy === "version" ? "Uploading…" : "Upload new version"}
            </button>
            <input ref={picker} type="file" accept={ACCEPT.join(",")} hidden onChange={(e) => (e.target.files?.[0] && newVersion(e.target.files[0]), (e.target.value = ""))} />
          </div>
          {error && <p className={s.error} role="alert">{error}</p>}
          <TextField label="Title" value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <TextArea label="Description (optional)" value={form.description} maxLength={1000} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <Segmented
            label="Who can see this reference"
            value={form.visibility}
            onChange={(visibility) => setForm({ ...form, visibility, approval: visibility === "business" ? false : form.approval })}
            options={[{ value: "customer", label: "Customer visible" }, { value: "business", label: "Business only" }]}
          />
          {form.visibility === "customer" && (
            <div className={s.approveRow}>
              <Toggle label={`Ask ${customerName} to approve this design`} checked={form.approval} onChange={(approval) => setForm({ ...form, approval })} />
            </div>
          )}
          {form.visibility === "customer" && form.approval && <p className={s.caption}>Sent when the order is published. Approval is tied to version {current.version}.</p>}
          <FlowActions>
            <Button type="button" onClick={onSave} loading={busy === "save"} loadingLabel="Saving…">
              Save
            </Button>
            <Button type="button" variant="ghost" onClick={onRemove} disabled={!!busy}>
              {busy === "remove" ? "Removing…" : "Remove"}
            </Button>
          </FlowActions>
        </>
      )}
    </Drawer>
  );
}
