"use client";

import { useState, useTransition } from "react";
import { banUser, updateReport } from "../../actions";

export function ReportActions({ reportId, reportedUser, canBan }: { reportId: string; reportedUser: string | null; canBan: boolean }) {
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  const act = (p: Promise<{ ok: boolean; message?: string; error?: string }>) =>
    start(async () => {
      const r = await p;
      setMsg(r.ok ? (r.message ?? "Done.") : (r.error ?? "Failed."));
    });

  return (
    <section className="box">
      <h3 className="text-lg">Decision</h3>
      <textarea className="input min-h-20 resize-none" maxLength={2000} placeholder="What you decided and why" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Resolution note" />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" disabled={pending} onClick={() => act(updateReport(reportId, "in_review", note))}>
          Mark in review
        </button>
        <button type="button" className="btn-alt" disabled={pending || !note.trim()} onClick={() => act(updateReport(reportId, "actioned", note))}>
          Actioned
        </button>
        <button type="button" className="btn" disabled={pending || !note.trim()} onClick={() => act(updateReport(reportId, "dismissed", note))}>
          Dismiss
        </button>
      </div>
      {reportedUser && canBan && (
        <>
          <input className="input" maxLength={200} placeholder="Ban reason (kept in the audit log)" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Ban reason" />
          <button type="button" className="btn border-0 bg-coral text-plum" disabled={pending || reason.trim().length < 3} onClick={() => act(banUser(reportedUser, reason))}>
            Ban this user
          </button>
        </>
      )}
      {msg && (
        <p role="status" className="font-semibold text-cyan">
          {msg}
        </p>
      )}
    </section>
  );
}
