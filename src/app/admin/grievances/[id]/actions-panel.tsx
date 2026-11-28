"use client";

import { useState, useTransition } from "react";
import { unlockAge, updateGrievance } from "../../actions";

export function GrievanceActions({ id, acknowledged, userId }: { id: string; acknowledged: boolean; userId: string | null }) {
  const [outcome, setOutcome] = useState("");
  const [ageNote, setAgeNote] = useState("");
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  const act = (status: string, ack: boolean) =>
    start(async () => {
      const r = await updateGrievance(id, status, outcome, ack);
      setMsg(r.ok ? (r.message ?? "Saved.") : r.error);
    });
  return (
    <section className="box">
      <h3 className="text-lg">Response</h3>
      <textarea className="input min-h-20 resize-none" maxLength={4000} placeholder="What was done (shown to the complainant)" value={outcome} onChange={(e) => setOutcome(e.target.value)} aria-label="Outcome" />
      <div className="flex flex-wrap gap-2">
        {!acknowledged && (
          <button type="button" className="btn" disabled={pending} onClick={() => act("in_review", true)}>
            Acknowledge
          </button>
        )}
        <button type="button" className="btn-alt" disabled={pending || !outcome.trim()} onClick={() => act("actioned", true)}>
          Resolve: actioned
        </button>
        <button type="button" className="btn" disabled={pending || !outcome.trim()} onClick={() => act("dismissed", true)}>
          Resolve: no action
        </button>
      </div>
      <p className="text-[13px] text-mute">Replies to the complainant&apos;s email are sent by the grievance officer outside the app for now.</p>
      {userId && (
        <details className="text-[13px]">
          <summary className="cursor-pointer">Unlock an age-locked account</summary>
          <p className="my-2 text-mute">Only after checking they are 18+ another way (for example DigiLocker or ID seen on a call). Say how.</p>
          <input className="input" maxLength={200} value={ageNote} onChange={(e) => setAgeNote(e.target.value)} placeholder="How age was checked" aria-label="How age was checked" />
          <button
            type="button"
            className="btn mt-2"
            disabled={pending || ageNote.trim().length < 3}
            onClick={() =>
              start(async () => {
                const r = await unlockAge(userId, ageNote);
                setMsg(r.ok ? (r.message ?? "Unlocked.") : r.error);
              })
            }
          >
            Unlock age
          </button>
        </details>
      )}
      {msg && (
        <p role="status" className="font-semibold text-cyan">
          {msg}
        </p>
      )}
    </section>
  );
}
