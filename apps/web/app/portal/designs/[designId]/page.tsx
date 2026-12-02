"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Controls";
import { Modal } from "@/components/ui/Modal";
import { TextArea } from "@/components/ui/TextArea";
import { TextField } from "@/components/ui/TextField";
import { api } from "@/lib/api";
import { DESIGN_STATUS, dateTime, shortDate, type Attachment, type DesignDetail } from "@/lib/portal";
import { PortalHeader } from "../../PortalShell";
import { AttachmentList, FilePicker, LoadError, Loading, useAction, useLoad } from "../../parts";
import s from "../../portal.module.css";

const KIND_LABEL = { approval: "Approved", change_request: "Requested changes", feedback: "Comment" } as const;

/** Design detail (FE-05): approve this exact version, request changes or comment. */
export default function DesignPage() {
  const { designId } = useParams<{ designId: string }>();
  const { data, setData, error, reload } = useLoad<{ design: DesignDetail }>(`/customer-portal/designs/${designId}`);
  const action = useAction();
  const [mode, setMode] = useState<"none" | "approve" | "changes" | "comment">("none");
  const [text, setText] = useState("");
  const [area, setArea] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);

  if (error) return <LoadError message={error} retry={reload} />;
  if (!data) return <Loading />;
  const d = data.design;
  const st = DESIGN_STATUS[d.status];
  const canRespond = d.status === "awaiting" || d.status === "changes_requested";

  function reset() {
    setMode("none");
    setText("");
    setArea("");
    setFiles([]);
  }

  async function submit(path: string, body: unknown) {
    const out = await action.run(() => api<{ design: DesignDetail }>(`/customer-portal/designs/${d.id}/${path}`, { body }));
    if (out) {
      setData(out);
      reset();
    } else {
      // A newer version may have arrived: show it.
      void reload();
    }
  }

  return (
    <>
      <Link href="/portal/designs" className={s.back}>
        ← All designs
      </Link>
      <PortalHeader title={d.title} lead={`${d.garment ? `${d.garment} · ` : ""}Version ${d.version} · shared ${shortDate(d.uploaded_at)}`} action={<Badge tone={st.tone}>{st.label}</Badge>} />
      <div className={s.grid}>
        <div className={s.col}>
          <div className={s.viewer}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={d.url} alt={d.title} />
          </div>
          {(d.description || d.note) && (
            <section className={s.card}>
              {d.description && <p className={s.muted}>{d.description}</p>}
              {d.note && (
                <div>
                  <p className={s.eyebrow}>Note from your designer</p>
                  <p className={s.update}>{d.note}</p>
                </div>
              )}
            </section>
          )}
        </div>

        <div className={s.col}>
          {action.error && <Alert title="That didn’t go through">{action.error}</Alert>}
          {d.status === "approved" && (
            <Notice tone="success" title={`You approved version ${d.version}`}>
              If your designer shares a new version, you’ll be asked to approve it again.
            </Notice>
          )}

          {mode === "changes" ? (
            <form
              className={s.card}
              onSubmit={(e) => {
                e.preventDefault();
                void submit("change-requests", { version: d.version, description: text, affected_area: area || null, attachment_ids: files.map((f) => f.id) });
              }}
            >
              <h2 className={s.cardTitle}>Request changes</h2>
              <TextArea label="What would you like changed?" value={text} onChange={(e) => setText(e.target.value)} rows={5} maxLength={4000} required invalid={!!action.fields.description} />
              <TextField label="Which part? (optional)" value={area} onChange={(e) => setArea(e.target.value)} maxLength={60} />
              <FilePicker value={files} onChange={setFiles} label="Add reference images" />
              <div className={s.row}>
                <Button type="submit" loading={action.busy} loadingLabel="Sending…" disabled={!text.trim()}>
                  Send request
                </Button>
                <Button type="button" variant="ghost" onClick={reset}>
                  Cancel
                </Button>
              </div>
            </form>
          ) : mode === "comment" ? (
            <form
              className={s.card}
              onSubmit={(e) => {
                e.preventDefault();
                void submit("feedback", { version: d.version, body: text });
              }}
            >
              <h2 className={s.cardTitle}>Leave a comment</h2>
              <TextArea label="Your comment" value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={4000} required />
              <div className={s.row}>
                <Button type="submit" loading={action.busy} loadingLabel="Sending…" disabled={!text.trim()}>
                  Post comment
                </Button>
                <Button type="button" variant="ghost" onClick={reset}>
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <section className={s.card}>
              <h2 className={s.cardTitle}>{canRespond ? "What do you think?" : "Share your thoughts"}</h2>
              {canRespond && (
                <>
                  <Button block onClick={() => setMode("approve")}>
                    Approve version {d.version}
                  </Button>
                  <Button block variant="secondary" onClick={() => setMode("changes")}>
                    Request changes
                  </Button>
                </>
              )}
              <Button block variant={canRespond ? "ghost" : "secondary"} onClick={() => setMode("comment")}>
                Leave a comment
              </Button>
            </section>
          )}

          {d.responses.length > 0 && (
            <section className={s.card} aria-labelledby="history">
              <h2 id="history" className={s.cardTitle}>
                Your responses
              </h2>
              <ul className={s.list}>
                {[...d.responses].reverse().map((r) => (
                  <li key={r.id} className={s.listItem} style={{ alignItems: "flex-start" }}>
                    <span className={s.listBody}>
                      <span className={s.listTitle}>
                        {KIND_LABEL[r.kind]} · v{r.version}
                      </span>
                      {r.affected_area && <span className={s.small}>Area: {r.affected_area}</span>}
                      {r.body && <span className={s.muted}>{r.body}</span>}
                      <AttachmentList items={r.attachments} />
                      <span className={s.small}>{dateTime(r.created_at)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>

      <Modal
        open={mode === "approve"}
        onClose={() => setMode("none")}
        title={`Approve version ${d.version}?`}
        actions={
          <>
            <Button variant="secondary" onClick={() => setMode("none")}>
              Not yet
            </Button>
            <Button loading={action.busy} loadingLabel="Approving…" onClick={() => void submit("approve", { version: d.version, confirmed: true })}>
              Approve design
            </Button>
          </>
        }
      >
        Your designer will start making this garment from version {d.version}. If they share a new version later, you’ll be asked to approve it again.
      </Modal>
    </>
  );
}
