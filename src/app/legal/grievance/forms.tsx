"use client";

import { istDateTime } from "@/lib/time";
import { useActionState } from "react";
import { checkStatus, filePublic, type FileState, type StatusState } from "./actions";

export function PublicGrievanceForm() {
  const [state, action, pending] = useActionState<FileState, FormData>(filePublic, {});
  if (state.ticket) {
    return (
      <div className="box" role="status">
        <h3 className="text-lg">Complaint filed</h3>
        <p>
          Ticket <b>{state.ticket}</b>. Tracking code <b className="select-all">{state.code}</b>.
        </p>
        <p className="text-[13px] text-mute">Save both. We only show the code once and need it to show you the status.</p>
      </div>
    );
  }
  return (
    <form action={action} className="box">
      <h3 className="text-lg">File a complaint</h3>
      <label className="field">
        Type
        <select className="input" name="category" defaultValue="content">
          <option value="content">Content or a user on lowkey</option>
          <option value="ncii">Intimate or morphed image of me (handled within 2 hours)</option>
          <option value="account">An account</option>
          <option value="data_rights">My personal data (access, correction, erasure)</option>
          <option value="other">Something else</option>
        </select>
      </label>
      <label className="field">
        Email to reply to
        <input className="input" name="contact" type="email" required maxLength={254} autoComplete="email" />
      </label>
      <label className="field">
        What happened?
        <textarea className="input min-h-28 resize-none" name="description" required minLength={10} maxLength={4000} />
      </label>
      <p className="text-[13px] text-mute">Don&apos;t attach or paste intimate images. Describe them and where you saw them; we&apos;ll find them.</p>
      {state.error && (
        <p role="alert" className="font-semibold text-danger">
          {state.error}
        </p>
      )}
      <button className="btn-alt" disabled={pending} aria-busy={pending}>
        {pending ? "Filing…" : "File complaint"}
      </button>
    </form>
  );
}

export function StatusForm() {
  const [state, action, pending] = useActionState<StatusState, FormData>(checkStatus, {});
  return (
    <form action={action} className="box">
      <h3 className="text-lg">Check a complaint</h3>
      <input className="input" name="ticket" placeholder="Ticket, e.g. LK-2026-000123" required maxLength={32} aria-label="Ticket number" />
      <input className="input" name="code" placeholder="Tracking code" required maxLength={64} autoComplete="off" aria-label="Tracking code" />
      {state.error && (
        <p role="alert" className="font-semibold text-danger">
          {state.error}
        </p>
      )}
      {state.result && (
        <p role="status">
          <b>{state.result.ticket}</b>: {state.result.status.replace("_", " ")}
          {state.result.acknowledged ? ", acknowledged" : ""}. {state.result.resolved_at ? "Resolved." : `Due by ${istDateTime(state.result.resolve_due)}.`}
          {state.result.outcome ? <span className="block text-mute">{state.result.outcome}</span> : null}
        </p>
      )}
      <button className="btn" disabled={pending} aria-busy={pending}>
        Check status
      </button>
    </form>
  );
}
