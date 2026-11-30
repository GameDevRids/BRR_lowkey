"use client";

import { istDateTime } from "@/lib/time";
import Link from "next/link";
import { useState, useTransition } from "react";
import { deleteAccount, fileGrievance, sendFeedback, setVisibility } from "./actions";

type Grievance = { ticket: string; category: string; status: string; resolve_due: string; outcome: string | null };

const CATEGORIES = [
  ["content", "Content or another user"],
  ["ncii", "Intimate or morphed image of me (urgent)"],
  ["account", "My account"],
  ["data_rights", "My data (access, correction, erasure)"],
  ["other", "Something else"],
] as const;

export function SafetyPanel(props: { paused: boolean; hideOwnCollege: boolean; grievances: Grievance[]; isStaff: boolean; testing?: boolean }) {
  const [paused, setPaused] = useState(props.paused);
  const [hide, setHide] = useState(props.hideOwnCollege);
  const [note, setNote] = useState("");
  const [feedback, setFeedback] = useState("");
  const [gCategory, setGCategory] = useState<string>("content");
  const [gText, setGText] = useState("");
  const [ticket, setTicket] = useState<{ ticket: string; code: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [typed, setTyped] = useState("");
  const [pending, start] = useTransition();

  const toggle = (which: "pause" | "hide", value: boolean) =>
    start(async () => {
      const set = which === "pause" ? setPaused : setHide;
      set(value);
      const r = await setVisibility(which === "pause" ? value : null, which === "hide" ? value : null);
      if (!r.ok) {
        set(!value);
        setNote(r.error);
      }
    });

  return (
    <>
      <div className="box">
        <label className="flex items-center justify-between gap-3.5">
          <span>Hide people from my own college, and hide me from them</span>
          <input className="switch" type="checkbox" checked={hide} disabled={pending} onChange={(e) => toggle("hide", e.target.checked)} />
        </label>
        <label className="flex items-center justify-between gap-3.5">
          <span>Pause my profile (nobody new sees you; your chats stay)</span>
          <input className="switch" type="checkbox" checked={paused} disabled={pending} onChange={(e) => toggle("pause", e.target.checked)} />
        </label>
        <p className="text-[13px] text-mute">Every chat already disappears 24 hours after sending, or after one view.</p>
        <a className="btn" href="/api/me/export" download>
          Download my data
        </a>
      </div>

      <details className="accordion">
        <summary>What we collect</summary>
        <p>
          {props.testing ? "Email" : "College email"} and date of birth to verify you. Your profile, to match you. Reports, to keep people safe. No contacts, no exact
          location, no ads, no trackers.
        </p>
        <p className="text-[13px] text-mute">
          Report evidence and complaint records are kept longer than chats, for our safety team and the law.{" "}
          <Link className="underline" href="/legal/privacy">
            Privacy notice
          </Link>
        </p>
      </details>

      <details className="accordion">
        <summary>Complaints</summary>
        <p className="text-[13px] text-mute">
          Goes to our grievance officer. Intimate-image complaints are handled within 2 hours.{" "}
          <Link className="underline" href="/legal/grievance">
            Grievance officer
          </Link>
        </p>
        <select className="input" value={gCategory} onChange={(e) => setGCategory(e.target.value)} aria-label="Complaint type">
          {CATEGORIES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <textarea className="input min-h-20 resize-none" maxLength={4000} value={gText} onChange={(e) => setGText(e.target.value)} placeholder="What happened?" aria-label="Complaint details" />
        <button
          type="button"
          className="btn-alt"
          disabled={pending || gText.trim().length < 10}
          onClick={() =>
            start(async () => {
              const r = await fileGrievance(gCategory, gText);
              if (r.ok) {
                setTicket({ ticket: r.ticket, code: r.code });
                setGText("");
              } else setNote(r.error);
            })
          }
        >
          File complaint
        </button>
        {ticket && (
          <p className="text-[13px]" role="status">
            Filed as <b>{ticket.ticket}</b>. Tracking code: <b className="select-all">{ticket.code}</b> (save it; we only show it once).
          </p>
        )}
        {props.grievances.length > 0 && (
          <ul className="flex flex-col gap-2 text-[13px]">
            {props.grievances.map((g) => (
              <li key={g.ticket} className="rounded-[18px] bg-white/5 p-3">
                <b>{g.ticket}</b> · {g.status.replace("_", " ")} · due {istDateTime(g.resolve_due)}
                {g.outcome ? <span className="block text-mute">{g.outcome}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </details>

      <details className="accordion">
        <summary>Feedback</summary>
        <label className="field">
          What should we fix or add?
          <textarea className="input min-h-20 resize-none" maxLength={2000} value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="Bugs, ideas, anything" />
        </label>
        <button
          type="button"
          className="btn-alt"
          disabled={pending || !feedback.trim()}
          onClick={() =>
            start(async () => {
              const r = await sendFeedback(feedback);
              setNote(r.ok ? (r.message ?? "Thanks.") : r.error);
              if (r.ok) setFeedback("");
            })
          }
        >
          Send feedback
        </button>
      </details>

      {props.isStaff && (
        <Link className="btn" href="/admin">
          Safety team console
        </Link>
      )}

      <details className="accordion">
        <summary>Delete my account and data</summary>
        <p className="text-[13px] text-mute">
          Deleting withdraws your consent and erases your profile, photos, matches and messages. Report evidence and complaint records are kept
          as our retention policy says.
        </p>
        <button type="button" className="btn" onClick={() => setConfirmDelete(true)}>
          Delete my account and data
        </button>
      </details>

      {note ? (
        <p role="status" className="font-semibold text-cyan">
          {note}
        </p>
      ) : null}

      {confirmDelete && (
        <div className="fixed inset-0 z-30 flex flex-col justify-end bg-[rgb(8_3_16/0.65)] backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="del-h">
          <div className="sheet-up mx-auto flex w-full max-w-[430px] flex-col gap-4 rounded-t-[34px] border-t border-line bg-sheet px-[22px] py-7">
            <h2 id="del-h" className="text-[28px]">
              Delete everything?
            </h2>
            <p>Your profile, photos, matches, chats and calls are erased and you are signed out. This can&apos;t be undone.</p>
            <label className="field">
              Type DELETE to confirm
              <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
            </label>
            <button
              type="button"
              className="btn-alt"
              disabled={pending || typed.trim().toUpperCase() !== "DELETE"}
              onClick={() =>
                start(async () => {
                  const r = await deleteAccount(typed);
                  if (r && !r.ok) setNote(r.error);
                })
              }
            >
              {pending ? "Deleting…" : "Delete my account"}
            </button>
            <button type="button" className="btn" onClick={() => setConfirmDelete(false)} autoFocus>
              Keep my account
            </button>
          </div>
        </div>
      )}
    </>
  );
}
