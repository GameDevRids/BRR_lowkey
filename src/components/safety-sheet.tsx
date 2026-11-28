"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { blockUser, reportUser, unmatch } from "@/app/safety/actions";

const REASONS = [
  ["harassment", "Harassment or threats"],
  ["intimate_image", "Shared or threatened to share an intimate or morphed image of me"],
  ["shared_content", "Shared my chats or photos"],
  ["fake_profile", "Fake profile"],
  ["underage", "Looks under 18"],
  ["spam", "Spam or scam"],
  ["other", "Something else"],
] as const;

type Reason = (typeof REASONS)[number][0];

/**
 * Report, block and unmatch, in the slide-up sheet style. Reporting also
 * blocks. The other person is never told who reported them.
 */
export function SafetySheet(props: {
  targetId: string;
  name: string;
  matchId?: string;
  onClose: () => void;
  onDone?: (message: string) => void;
  startOnReport?: boolean;
}) {
  const router = useRouter();
  const [view, setView] = useState<"menu" | "report" | "block">(props.startOnReport ? "report" : "menu");
  const [reason, setReason] = useState<Reason | null>(null);
  const [details, setDetails] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const finish = (r: { ok: true; message?: string } | { ok: false; error: string }, leave: boolean) => {
    if (!r.ok) return setError(r.error);
    props.onDone?.(r.message ?? "Done.");
    props.onClose();
    if (leave) router.push("/chats");
    router.refresh();
  };

  return (
    <div className="fixed inset-0 z-30 flex flex-col justify-end bg-[rgb(8_3_16/0.65)] backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="safety-h">
      <div className="sheet-up mx-auto flex max-h-[92%] w-full max-w-[430px] flex-col gap-4 overflow-auto rounded-t-[34px] border-t border-line bg-sheet px-[22px] py-7">
        {view === "menu" && (
          <>
            <h2 id="safety-h" className="text-[28px]">
              {props.name}
            </h2>
            <button type="button" className="btn-alt" onClick={() => setView("report")}>
              Report {props.name}
            </button>
            <button type="button" className="btn" onClick={() => setView("block")}>
              Block {props.name}
            </button>
            {props.matchId && (
              <button type="button" className="btn" disabled={pending} onClick={() => start(async () => finish(await unmatch(props.matchId!), true))}>
                Unmatch
              </button>
            )}
            <button type="button" className="btn" onClick={props.onClose} autoFocus>
              Cancel
            </button>
          </>
        )}

        {view === "report" && (
          <>
            <h2 id="safety-h" className="text-[28px]">
              Report {props.name}
            </h2>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-semibold">What happened?</legend>
              {REASONS.map(([v, l]) => (
                <label key={v} className="glass flex cursor-pointer items-center gap-3 rounded-[18px] px-4 py-3 has-[:checked]:border-text">
                  <input type="radio" name="reason" value={v} checked={reason === v} onChange={() => setReason(v)} className="accent-violet" />
                  <span>{l}</span>
                </label>
              ))}
            </fieldset>
            {reason === "intimate_image" && (
              <p className="box text-[13px]">
                We treat this as urgent and act within 2 hours. Their profile is hidden while we review. If you are in danger, call 112. You
                can also report to the National Cyber Crime portal (cybercrime.gov.in) or call 1930.
              </p>
            )}
            <label className="field">
              Anything else we should know? (optional)
              <textarea className="input min-h-20 resize-none" maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} />
            </label>
            <p className="text-[13px] text-mute">
              Reporting also blocks them. They aren&apos;t told who reported them. We save a copy of your conversation and their profile for our
              safety team, even after the chat disappears.
            </p>
            {error && (
              <p role="alert" className="font-semibold text-danger">
                {error}
              </p>
            )}
            <button
              type="button"
              className="btn-alt"
              disabled={!reason || pending}
              onClick={() => reason && start(async () => finish(await reportUser(props.targetId, reason, details), Boolean(props.matchId)))}
            >
              {pending ? "Sending…" : "Report and block"}
            </button>
            <button type="button" className="btn" onClick={props.startOnReport ? props.onClose : () => setView("menu")}>
              {props.startOnReport ? "Cancel" : "Back"}
            </button>
          </>
        )}

        {view === "block" && (
          <>
            <h2 id="safety-h" className="text-[28px]">
              Block {props.name}?
            </h2>
            <p>You won&apos;t see each other anywhere in lowkey. Your match and chat end now. They aren&apos;t told.</p>
            {error && (
              <p role="alert" className="font-semibold text-danger">
                {error}
              </p>
            )}
            <button
              type="button"
              className="btn-alt"
              disabled={pending}
              onClick={() => start(async () => finish(await blockUser(props.targetId), Boolean(props.matchId)))}
            >
              Block
            </button>
            <button type="button" className="btn" onClick={() => setView("menu")}>
              Back
            </button>
          </>
        )}
      </div>
    </div>
  );
}
