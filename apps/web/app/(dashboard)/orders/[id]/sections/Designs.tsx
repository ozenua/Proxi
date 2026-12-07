"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Controls";
import { Drawer } from "@/components/ui/Drawer";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { TextArea } from "@/components/ui/TextArea";
import { TextField } from "@/components/ui/TextField";
import { api } from "@/lib/api";
import { formatBytes } from "@/lib/setup";
import { DESIGN_STATUS, dateTime, sectionHref, type DesignDetail, type DesignSummary, type GarmentRow } from "@/lib/workspace";
import { ACCEPT, AttachmentList, Card, checkFile, Empty, LoadError, PrivateTag, Skeleton, useAction, useErrorText, useLoad } from "../../../ws";
import s from "../../../workspace.module.css";
import { useOrder } from "../OrderWorkspace";
import { CommentThread } from "../../../CommentThread";
import { Segmented } from "@/components/ui/Controls";

/** Designs (PRD §6, WS-ORD-05): files, immutable versions, visibility and review outcomes. */
export function Designs() {
  const { order, item, go, refresh, readOnly } = useOrder();
  const list = useLoad<{ designs: DesignSummary[] }>(item ? null : `/orders/${order.id}/designs`);
  const garments = useLoad<{ garments: GarmentRow[] }>(`/orders/${order.id}/garments`);
  const [uploading, setUploading] = useState(false);

  if (item) return <DesignDetailView id={item} garments={garments.data?.garments.filter((g) => !g.archived_at) ?? []} />;
  if (list.error) return <LoadError message={list.error.message} retry={list.reload} />;
  if (!list.data) return <Skeleton rows={3} label="Loading designs" />;
  const designs = [...list.data.designs].sort((a, b) => rank(a) - rank(b));

  return (
    <div className={s.stack}>
      <Card
        title={`Designs (${designs.length})`}
        id="designs"
        action={
          !readOnly && (
            <Button size="sm" onClick={() => setUploading(true)}>
              Upload design
            </Button>
          )
        }
      >
        <p className={s.small}>New uploads are private until you share them or send them for review.</p>
        {designs.length ? (
          <div className={s.cards}>
            {designs.map((d) => (
              <button key={d.id} type="button" className={s.tile} onClick={() => go("garments", d.id, "design")}>
                <span className={s.thumb}>
                  {d.kind === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={d.url} alt="" />
                  ) : (
                    "PDF"
                  )}
                </span>
                <span className={s.listBody}>
                  <span className={s.listTitle}>
                    {d.title} · v{d.version}
                  </span>
                  <span className={s.small}>
                    {d.garment?.name ?? "No garment"} · {dateTime(d.updated_at)}
                  </span>
                  {d.latest_feedback?.body && <span className={s.small}>“{d.latest_feedback.body.slice(0, 80)}”</span>}
                </span>
                <span className={s.row}>
                  <Badge tone={DESIGN_STATUS[d.status].tone}>{DESIGN_STATUS[d.status].label}</Badge>
                  {d.visibility === "business" ? <PrivateTag /> : <span className={s.visTag}>Customer can see</span>}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <Empty title="No designs yet" action={!readOnly && <Button size="sm" onClick={() => setUploading(true)}>Upload a design or reference</Button>}>
            Sketches, mood boards and references live here. Share one for the customer’s approval when it’s ready.
          </Empty>
        )}
      </Card>
      <UploadDesign
        open={uploading}
        garments={garments.data?.garments.filter((g) => !g.archived_at) ?? []}
        onClose={() => setUploading(false)}
        onDone={(d) => {
          setUploading(false);
          void refresh();
          go("garments", d.id, "design");
        }}
      />
    </div>
  );
}

/** Things waiting on the designer first, then the customer, then the rest. */
function rank(d: DesignSummary) {
  return { changes_requested: 0, awaiting: 1, draft: 2, shared: 3, approved: 4 }[d.status];
}

function UploadDesign({ open, garments, onClose, onDone }: { open: boolean; garments: GarmentRow[]; onClose: () => void; onDone: (d: DesignDetail) => void }) {
  const { order } = useOrder();
  const text = useErrorText();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [garment, setGarment] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setFile(null);
      setTitle("");
      setGarment("");
      setError(null);
    }
  }, [open]);

  async function upload() {
    if (!file) return;
    const bad = checkFile(file);
    if (bad) return setError(bad);
    setBusy(true);
    setError(null);
    try {
      const q = new URLSearchParams({ ...(title.trim() ? { title: title.trim() } : {}), ...(garment ? { garment_id: garment } : {}) });
      const { design } = await api<{ design: DesignDetail }>(`/orders/${order.id}/designs?${q}`, { raw: file, headers: { "X-File-Name": encodeURIComponent(file.name) } });
      onDone(design);
    } catch (err) {
      setError(text(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer open={open} onClose={onClose} title="Upload design">
      <form
        className={s.form}
        onSubmit={(e) => {
          e.preventDefault();
          void upload();
        }}
      >
        {error && <Alert title="Upload failed">{error}</Alert>}
        <div className={s.stackTight}>
          <div className={s.row}>
            <Button type="button" variant="secondary" onClick={() => input.current?.click()}>
              {file ? "Choose another file" : "Choose file"}
            </Button>
            <span className={s.small}>{file ? `${file.name} · ${formatBytes(file.size)}` : "PNG, JPG, WebP or PDF · up to 10 MB"}</span>
          </div>
          <input
            ref={input}
            type="file"
            accept={ACCEPT}
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setFile(f);
              if (f && !title) setTitle(f.name.replace(/\.[a-z0-9]+$/i, ""));
            }}
          />
        </div>
        <TextField label="Title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
        <Select label="Garment (optional)" value={garment} options={[{ value: "", label: "Not linked to a garment" }, ...garments.map((g) => ({ value: g.id, label: g.name }))]} onChange={setGarment} />
        <p className={s.small}>It starts private. You choose when the customer sees it.</p>
        <div className={s.formActions}>
          <Button type="submit" loading={busy} loadingLabel="Uploading…" disabled={!file}>
            Upload
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Drawer>
  );
}

function DesignDetailView({ id, garments }: { id: string; garments: GarmentRow[] }) {
  const { order, refresh, readOnly } = useOrder();
  const { data, setData, error, reload } = useLoad<{ design: DesignDetail }>(`/orders/${order.id}/designs/${id}`);
  const action = useAction(() => void refresh());
  const text = useErrorText();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<null | "review" | "withdraw" | "hide">(null);
  const [versionNote, setVersionNote] = useState("");
  const [versionFile, setVersionFile] = useState<File | null>(null);
  const [versionBusy, setVersionBusy] = useState(false);
  const [versionError, setVersionError] = useState<string | null>(null);
  const [commentVersion, setCommentVersion] = useState<number | null>(null);
  const versionInput = useRef<HTMLInputElement>(null);

  if (error) {
    return (
      <div className={s.stack}>
        <Link href={sectionHref(order.id, "garments", null, "design")} className={s.back}>
          ← All designs
        </Link>
        <LoadError message={error.status === 404 ? "This design isn’t part of this order." : error.message} retry={error.status === 404 ? undefined : reload} />
      </div>
    );
  }
  if (!data) return <Skeleton rows={4} label="Loading design" />;
  const d = data.design;
  const st = DESIGN_STATUS[d.status];
  const inReview = d.status === "awaiting" || d.status === "changes_requested";

  async function post(path: string, body: unknown = {}) {
    const out = await action.run(() => api<{ design: DesignDetail }>(`/orders/${order.id}/designs/${d.id}/${path}`, { body }));
    if (out) {
      setData(out);
      setConfirm(null);
    }
  }

  async function patch(body: Record<string, unknown>) {
    const out = await action.run(() => api<{ design: DesignDetail }>(`/orders/${order.id}/designs/${d.id}`, { method: "PATCH", body }));
    if (out) {
      setData(out);
      setConfirm(null);
      setEditing(false);
    }
  }

  async function uploadVersion() {
    if (!versionFile) return;
    const bad = checkFile(versionFile);
    if (bad) return setVersionError(bad);
    setVersionBusy(true);
    setVersionError(null);
    try {
      const out = await api<{ design: DesignDetail }>(`/orders/${order.id}/designs/${d.id}/versions`, {
        raw: versionFile,
        headers: { "X-File-Name": encodeURIComponent(versionFile.name), ...(versionNote.trim() ? { "X-Version-Note": encodeURIComponent(versionNote.trim()) } : {}) },
      });
      setData(out);
      setVersionFile(null);
      setVersionNote("");
      void refresh();
    } catch (err) {
      setVersionError(text(err));
    } finally {
      setVersionBusy(false);
    }
  }

  return (
    <div className={s.stack}>
      <Link href={sectionHref(order.id, "garments", null, "design")} className={s.back}>
        ← All designs
      </Link>
      {action.error && !confirm && <Alert title="That didn’t go through">{action.error}</Alert>}
      {d.status === "changes_requested" && (
        <Notice tone="warning" title="The customer asked for changes">
          Read their request below, then upload a revised version. It will go back to them for review.
        </Notice>
      )}
      <div className={s.grid}>
        <div className={s.stack}>
          <Card
            title={
              <span className={s.row}>
                {d.title} · v{d.version}
              </span>
            }
            id="design"
            action={
              <div className={s.row}>
                <Badge tone={st.tone}>{st.label}</Badge>
                {d.visibility === "business" ? <PrivateTag /> : <span className={s.visTag}>Customer can see</span>}
              </div>
            }
          >
            <div className={s.preview}>
              {d.kind === "image" ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={d.url} alt={`${d.title}, version ${d.version}`} />
              ) : (
                <a href={d.url} target="_blank" rel="noreferrer" className={`${s.previewDoc} ${s.link}`}>
                  Open {d.file_name}
                </a>
              )}
            </div>
            <div className={s.row}>
              <a href={d.url} target="_blank" rel="noreferrer" className={s.link}>
                Open full size
              </a>
              <span className={s.small}>{d.garment ? `For ${d.garment.name}` : "Not linked to a garment"}</span>
            </div>
            {d.description && <p className={s.body}>{d.description}</p>}
          </Card>

          <Card title="Customer feedback" id="feedback">
            {d.responses.length ? (
              <ol className={s.list}>
                {[...d.responses].reverse().map((r) => (
                  <li key={r.id} className={s.listItem} style={{ alignItems: "flex-start" }}>
                    <span className={s.listBody} style={{ gap: 6 }}>
                      <span className={s.listTitle}>
                        {r.kind === "approval" ? `Approved v${r.version}` : r.kind === "change_request" ? `Requested changes to v${r.version}` : `Comment on v${r.version}`}
                        {r.affected_area ? ` · ${r.affected_area}` : ""}
                      </span>
                      {r.body && <span className={s.body}>{r.body}</span>}
                      <AttachmentList items={r.attachments} />
                    </span>
                    <span className={s.small}>{dateTime(r.created_at)}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className={s.muted}>{d.visibility === "customer" ? "The customer hasn’t responded yet." : "Share this design to collect the customer’s feedback."}</p>
            )}
          </Card>

          <Card
            title="Comments"
            id="design-comments"
            action={
              d.versions.length > 1 && (
                <Segmented
                  label="Version"
                  size="sm"
                  value={String(commentVersion ?? d.version)}
                  onChange={(v) => setCommentVersion(Number(v))}
                  options={[...d.versions].reverse().map((v) => ({ value: String(v.version), label: `v${v.version}` }))}
                />
              )
            }
          >
            <CommentThread key={`${d.id}-${commentVersion ?? d.version}`} orderId={order.id} contextType="design" contextId={d.id} version={commentVersion ?? d.version} readOnly={readOnly} subject={`version ${commentVersion ?? d.version}`} />
          </Card>

          <Card title="Version history" id="versions">
            <ol className={s.versions}>
              {d.versions.map((v) => (
                <li key={v.version} className={s.version}>
                  {v.mime.startsWith("image/") ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={v.url} alt="" className={s.versionThumb} />
                  ) : (
                    <span className={`${s.versionThumb} ${s.fileIcon}`}>PDF</span>
                  )}
                  <span className={s.listBody}>
                    <span className={s.listTitle}>
                      Version {v.version}
                      {v.version === d.version ? " (current)" : ""}
                    </span>
                    <span className={s.small}>
                      {dateTime(v.created_at)}
                      {v.approved_at ? ` · approved ${dateTime(v.approved_at)}` : ""}
                    </span>
                    {v.note && <span className={s.small}>“{v.note}”</span>}
                  </span>
                  <span className={s.row}>
                    <Badge tone={DESIGN_STATUS[v.state].tone}>{DESIGN_STATUS[v.state].label}</Badge>
                    <a href={v.url} target="_blank" rel="noreferrer" className={s.link}>
                      Open
                    </a>
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className={s.stack}>
          {!readOnly && (
            <Card title="Customer review" id="review">
              {d.status === "approved" ? (
                <p className={s.muted}>Approved for version {d.version}. Uploading a new version will need fresh approval.</p>
              ) : inReview ? (
                <>
                  <p className={s.muted}>{d.status === "awaiting" ? "Waiting for the customer to approve or request changes." : "Upload a revised version to send it back for review."}</p>
                  <div>
                    <Button size="sm" variant="secondary" onClick={() => setConfirm("withdraw")}>
                      Withdraw from review
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <p className={s.muted}>Ask the customer to approve version {d.version}. They’ll get an email if they’ve been invited.</p>
                  <div>
                    <Button size="sm" onClick={() => setConfirm("review")}>
                      Send for review
                    </Button>
                  </div>
                </>
              )}
              <div className={s.row} style={{ borderTop: "1px solid var(--color-border)", paddingTop: 12 }}>
                {d.visibility === "business" ? (
                  <Button size="sm" variant="ghost" loading={action.busy && !confirm} onClick={() => void patch({ visibility: "customer" })}>
                    Share without review
                  </Button>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => setConfirm("hide")}>
                    Make private
                  </Button>
                )}
              </div>
            </Card>
          )}

          {!readOnly && (
            <Card title="Upload a new version" id="new-version">
              <p className={s.small}>Each version is kept. Approval never carries over to a new version.</p>
              {versionError && <p className={s.fieldError}>{versionError}</p>}
              <div className={s.row}>
                <Button size="sm" variant="secondary" onClick={() => versionInput.current?.click()}>
                  {versionFile ? "Change file" : "Choose file"}
                </Button>
                <span className={s.small}>{versionFile?.name}</span>
                <input ref={versionInput} type="file" accept={ACCEPT} hidden onChange={(e) => setVersionFile(e.target.files?.[0] ?? null)} />
              </div>
              <TextArea label="What changed? (shown to the customer)" value={versionNote} onChange={(e) => setVersionNote(e.target.value)} rows={2} maxLength={1000} />
              <div>
                <Button size="sm" loading={versionBusy} loadingLabel="Uploading…" disabled={!versionFile} onClick={() => void uploadVersion()}>
                  Upload version {d.version + 1}
                </Button>
              </div>
            </Card>
          )}

          <Card title="Notes" id="notes" action={!readOnly && <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>Edit</Button>}>
            <div className={s.stackTight}>
              <span className={s.visTag} style={{ alignSelf: "flex-start" }}>
                Customer can see
              </span>
              <p className={`${s.note} ${s.noteCustomer}`}>{d.designer_note || <span className={s.small}>No note for the customer.</span>}</p>
            </div>
            <div className={s.stackTight}>
              <PrivateTag>Internal only</PrivateTag>
              <p className={s.note}>{d.internal_note || <span className={s.small}>No internal note.</span>}</p>
            </div>
          </Card>
        </div>
      </div>

      <EditDesign open={editing} design={d} garments={garments} busy={action.busy} error={action.error} onClose={() => setEditing(false)} onSave={(body) => void patch(body)} />

      <Modal
        open={confirm === "review"}
        onClose={() => setConfirm(null)}
        title={`Send “${d.title}” v${d.version} for review?`}
        actions={
          <>
            <Button variant="secondary" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button loading={action.busy} loadingLabel="Sending…" onClick={() => void post("review")}>
              Send for review
            </Button>
          </>
        }
      >
        The design becomes visible to the customer and they can approve this exact version or ask for changes.
        {action.error && <span className={s.fieldError}> {action.error}</span>}
      </Modal>
      <Modal
        open={confirm === "withdraw"}
        onClose={() => setConfirm(null)}
        title="Withdraw from review?"
        actions={
          <>
            <Button variant="secondary" onClick={() => setConfirm(null)}>
              Keep in review
            </Button>
            <Button loading={action.busy} loadingLabel="Withdrawing…" onClick={() => void post("withdraw")}>
              Withdraw
            </Button>
          </>
        }
      >
        The customer can still see the design but can’t approve it until you send it again.
        {action.error && <span className={s.fieldError}> {action.error}</span>}
      </Modal>
      <Modal
        open={confirm === "hide"}
        onClose={() => setConfirm(null)}
        tone="danger"
        title="Make this design private?"
        actions={
          <>
            <Button variant="secondary" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button variant="destructive" loading={action.busy} loadingLabel="Saving…" onClick={() => void patch({ visibility: "business" })}>
              Make private
            </Button>
          </>
        }
      >
        The customer won’t see it any more. {d.status === "approved" ? "Their approval is kept in the history." : "Any pending review is withdrawn."}
        {action.error && <span className={s.fieldError}> {action.error}</span>}
      </Modal>
    </div>
  );
}

function EditDesign({ open, design, garments, busy, error, onClose, onSave }: { open: boolean; design: DesignDetail; garments: GarmentRow[]; busy: boolean; error: string | null; onClose: () => void; onSave: (body: Record<string, unknown>) => void }) {
  const [f, setF] = useState({ title: "", description: "", designer_note: "", internal_note: "", garment_id: "" });
  useEffect(() => {
    if (open) setF({ title: design.title, description: design.description ?? "", designer_note: design.designer_note ?? "", internal_note: design.internal_note ?? "", garment_id: design.garment?.id ?? "" });
  }, [open, design]);
  return (
    <Drawer open={open} onClose={onClose} title="Edit design">
      <form
        className={s.form}
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ title: f.title, description: f.description || null, designer_note: f.designer_note || null, internal_note: f.internal_note || null, garment_id: f.garment_id || null });
        }}
      >
        {error && <Alert title="Not saved">{error}</Alert>}
        <TextField label="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={120} required />
        <Select label="Garment" value={f.garment_id} options={[{ value: "", label: "Not linked to a garment" }, ...garments.map((g) => ({ value: g.id, label: g.name }))]} onChange={(v) => setF({ ...f, garment_id: v })} />
        <TextArea label="Description" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} rows={3} maxLength={1000} />
        <div className={s.stackTight}>
          <span className={s.visTag} style={{ alignSelf: "flex-start" }}>
            Customer can see
          </span>
          <TextArea label="Note for the customer" value={f.designer_note} onChange={(e) => setF({ ...f, designer_note: e.target.value })} rows={3} maxLength={1000} />
        </div>
        <div className={s.stackTight}>
          <PrivateTag>Internal only</PrivateTag>
          <TextArea label="Internal note" value={f.internal_note} onChange={(e) => setF({ ...f, internal_note: e.target.value })} rows={3} maxLength={2000} />
        </div>
        <div className={s.formActions}>
          <Button type="submit" loading={busy} loadingLabel="Saving…" disabled={!f.title.trim()}>
            Save
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
