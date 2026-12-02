"use client";
import { useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { ButtonLink, Button } from "@/components/ui/Button";
import { Segmented } from "@/components/ui/Controls";
import { TextArea } from "@/components/ui/TextArea";
import { api } from "@/lib/api";
import { dateTime, type Attachment } from "@/lib/portal";
import { usePortal } from "../PortalProvider";
import { PortalHeader } from "../PortalShell";
import { Empty, FilePicker, LoadError, Loading, useAction, useLoad } from "../parts";
import s from "../portal.module.css";

const QUESTIONS = [
  { key: "garment", label: "How happy are you with the garment?", options: [["very_satisfied", "Love it"], ["satisfied", "Happy"], ["neutral", "It’s okay"], ["unsatisfied", "Not happy"]] },
  { key: "communication", label: "How was communication?", options: [["excellent", "Excellent"], ["good", "Good"], ["fair", "Fair"], ["poor", "Poor"]] },
  { key: "timeliness", label: "Was it ready on time?", options: [["on_time", "On time"], ["a_little_late", "A little late"], ["late", "Late"]] },
  { key: "order_again", label: "Would you order again?", options: [["definitely", "Definitely"], ["maybe", "Maybe"], ["no", "No"]] },
] as const;

type Key = (typeof QUESTIONS)[number]["key"];

/** Feedback (FE-12): once per order, consents opt-in and separate. */
export default function Feedback() {
  const { overview } = usePortal();
  const { data, setData, error, reload } = useLoad<{ eligible: boolean; submitted_at: string | null }>("/customer-portal/feedback");
  const action = useAction();
  const [rating, setRating] = useState(0);
  const [answers, setAnswers] = useState<Partial<Record<Key, string>>>({});
  const [comment, setComment] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [testimonial, setTestimonial] = useState(false);
  const [marketing, setMarketing] = useState(false);

  if (error) return <LoadError message={error} retry={reload} />;
  if (!data) return <Loading />;
  const business = overview.business.name;

  if (data.submitted_at) {
    return (
      <>
        <PortalHeader title="Feedback" />
        <Empty title="Thank you!">
          You shared feedback on {dateTime(data.submitted_at)}. {business} appreciates it.
        </Empty>
      </>
    );
  }
  if (!data.eligible) {
    return (
      <>
        <PortalHeader title="Feedback" />
        <Empty title="Not just yet">You can share feedback once you’ve confirmed you received your order.</Empty>
        <div style={{ marginTop: 16 }}>
          <ButtonLink href="/portal/collection" variant="secondary">
            Go to collection / delivery
          </ButtonLink>
        </div>
      </>
    );
  }

  async function submit() {
    const out = await action.run(() =>
      api<{ submitted: true }>("/customer-portal/feedback", {
        body: { rating, ...answers, comment: comment || null, testimonial_consent: testimonial, marketing_consent: marketing, attachment_ids: files.map((f) => f.id) },
      }),
    );
    if (out) setData({ eligible: true, submitted_at: new Date().toISOString() });
  }

  return (
    <>
      <PortalHeader title="How did we do?" lead={`Your feedback goes straight to ${business}.`} />
      <form
        className={s.card}
        style={{ maxWidth: 680, gap: 22 }}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {action.error && <Alert title="Feedback not sent">{action.error}</Alert>}
        <fieldset style={{ border: 0, margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 }}>
          <legend className={s.cardTitle} style={{ marginBottom: 10 }}>
            Overall rating
          </legend>
          <div className={s.stars} role="radiogroup" aria-label="Overall rating">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} out of 5`} className={`${s.star} ${n <= rating ? s.starOn : ""}`} onClick={() => setRating(n)}>
                ★
              </button>
            ))}
          </div>
        </fieldset>
        {QUESTIONS.map((q) => (
          <div key={q.key} className={s.picker}>
            <p className={s.cardTitle}>{q.label}</p>
            <Segmented
              label={q.label}
              size="sm"
              value={answers[q.key] ?? ""}
              onChange={(v) => setAnswers((a) => ({ ...a, [q.key]: v }))}
              options={q.options.map(([value, label]) => ({ value, label }))}
            />
          </div>
        ))}
        <TextArea label="Anything else? (optional)" value={comment} onChange={(e) => setComment(e.target.value)} rows={4} maxLength={2000} />
        <FilePicker value={files} onChange={setFiles} label="Add photos of your garment" />
        <div className={s.col} style={{ gap: 12 }}>
          <label className={s.check}>
            <input type="checkbox" checked={testimonial} onChange={(e) => setTestimonial(e.target.checked)} />
            <span>{business} may quote my feedback as a testimonial.</span>
          </label>
          <label className={s.check}>
            <input type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} />
            <span>{business} may use my photos in their marketing.</span>
          </label>
        </div>
        <div>
          <Button type="submit" loading={action.busy} loadingLabel="Sending…" disabled={rating === 0}>
            Send feedback
          </Button>
        </div>
      </form>
    </>
  );
}
