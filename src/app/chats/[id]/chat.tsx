"use client";
/* eslint-disable @next/next/no-img-element -- photos use short-lived signed URLs */

import type { RealtimePostgresInsertPayload } from "@supabase/supabase-js";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useCall } from "@/components/call-provider";
import { SafetySheet } from "@/components/safety-sheet";
import type { ChatMessage } from "@/lib/chat";
import { browserClient } from "@/lib/supabase/browser";
import { openOnce, refreshMessages, sendText, sendVoice, voiceUrl, type Opened } from "./actions";
import { LiveWave, VoiceBars } from "./voice";

const MAX_RECORD_MS = 60_000;

const ic = (d: string) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5 fill-none stroke-current stroke-2 [stroke-linecap:round] [stroke-linejoin:round]">
    <path d={d} />
  </svg>
);
const BACK = "M15 5l-7 7 7 7";
const MIC = "M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v3";
const UP = "M12 19V5M6 11l6-6 6 6";
const STOP = "M7 7h10v10H7z";
const FLAG = "M5 21V4h12l-2 4 2 4H5";
const GAME = "M7 8h10a5 5 0 0 1 0 10l-3-3h-4l-3 3A5 5 0 0 1 7 8zM8 11v3M6.5 12.5h3M16 12h.01";
const PHONE ="M5 4h4l2 5-3 2a12 12 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z";

const hoursLeft = (iso: string) => Math.max(1, Math.ceil((Date.parse(iso) - Date.now()) / 3_600_000));
const secs = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.round((ms % 60000) / 1000)).padStart(2, "0")}`;

type Row = {
  id: string;
  sender: string;
  kind: "text" | "voice";
  mode: "24h" | "once";
  body: string | null;
  duration_ms: number | null;
  created_at: string;
  expires_at: string;
};

function pickMime(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  return ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find((t) => MediaRecorder.isTypeSupported(t));
}

export function Chat(props: {
  matchId: string;
  myId: string;
  other: { userId: string; name: string; photo: string | null };
  opened: boolean;
  watermark: string;
  initial: ChatMessage[];
}) {
  const { matchId, myId, other } = props;
  const [messages, setMessages] = useState(props.initial);
  const [mode, setMode] = useState<"24h" | "once">("24h");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [veiled, setVeiled] = useState(false);
  const [opened, setOpened] = useState<Extract<Opened, { kind: "text" }> | null>(null);
  const [recording, setRecording] = useState<number | null>(null);
  const [liveStream, setLiveStream] = useState<MediaStream | null>(null);
  const [voiceSending, setVoiceSending] = useState(false);
  // The 24-hour voice note playing now, and how far through it is (0-1).
  const [playing, setPlaying] = useState<{ id: string; progress: number } | null>(null);
  const [sending, startSending] = useTransition();
  const recorder = useRef<MediaRecorder | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  // Audio the browser refused to start (autoplay rules after a network wait): one tap plays it.
  const [blocked, setBlocked] = useState<HTMLAudioElement | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const opening = useRef(new Set<string>());

  // Calls open once the conversation has started (the server checks this too). Latched, so
  // opening a view-once message or messages expiring doesn't turn calls off again.
  const [started, setStarted] = useState(props.opened);
  if (!started && messages.length > 0) setStarted(true);
  const canCall = started;
  const { call, busy } = useCall();
  const [safety, setSafety] = useState(false);

  const refresh = useCallback(async () => {
    const fresh = await refreshMessages(matchId).catch(() => null);
    if (fresh) setMessages(fresh);
  }, [matchId]);

  // Realtime: new messages arrive through RLS-checked inserts. Expiry and
  // view-once deletions are caught by the timer and a light refresh, so we
  // never subscribe to unfiltered delete events.
  useEffect(() => {
    const tick = setInterval(() => {
      setMessages((prev) => prev.filter((m) => Date.parse(m.expiresAt) > Date.now()));
      void refresh();
    }, 20_000);
    let supabase: ReturnType<typeof browserClient>;
    try {
      supabase = browserClient();
    } catch {
      return () => clearInterval(tick); // no Realtime: the 20-second refresh still delivers messages
    }
    const channel = supabase
      .channel(`match:${matchId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `match_id=eq.${matchId}` }, (payload: RealtimePostgresInsertPayload<Row>) => {
        const r = payload.new;
        setMessages((prev) =>
          prev.some((m) => m.id === r.id)
            ? prev
            : [
                ...prev,
                { id: r.id, sender: r.sender, kind: r.kind, mode: r.mode, body: r.body, durationMs: r.duration_ms, createdAt: r.created_at, expiresAt: r.expires_at },
              ],
        );
      })
      .subscribe();
    return () => {
      clearInterval(tick);
      void supabase.removeChannel(channel);
    };
  }, [matchId, refresh]);

  useEffect(() => endRef.current?.scrollIntoView({ block: "end" }), [messages.length]);

  // Screenshot deterrent: cover the chat whenever the app loses focus or is hidden.
  useEffect(() => {
    const hide = () => {
      setVeiled(true);
      setOpened(null);
      audio.current?.pause();
    };
    const onVis = () => document.hidden && hide();
    window.addEventListener("blur", hide);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("blur", hide);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  // Auto-close an opened view-once message.
  useEffect(() => {
    if (!opened) return;
    const t = setTimeout(() => setOpened(null), 15_000);
    return () => clearTimeout(t);
  }, [opened]);

  const send = () => {
    const body = text.trim();
    if (!body) return;
    startSending(async () => {
      const r = await sendText(matchId, body, mode);
      if (r.ok) {
        setText("");
        setError("");
        await refresh();
      } else setError(r.error);
    });
  };

  const play = (url: string, id?: string) => {
    audio.current?.pause();
    const a = new Audio(url);
    audio.current = a;
    setBlocked(null);
    setPlaying(id ? { id, progress: 0 } : null);
    if (id) {
      a.ontimeupdate = () => a.duration > 0 && setPlaying({ id, progress: a.currentTime / a.duration });
      a.onended = a.onpause = () => setPlaying((p) => (p?.id === id ? null : p));
    }
    a.play().catch(() => setBlocked(a));
  };

  // Leaving the chat throws away a recording in progress, turns the mic off and stops playback.
  useEffect(
    () => () => {
      audio.current?.pause();
      const rec = recorder.current;
      if (rec?.state === "recording") {
        rec.onstop = null;
        rec.stop();
        rec.stream.getTracks().forEach((t) => t.stop());
      }
    },
    [],
  );

  const startRecording = async () => {
    setError("");
    const mimeType = pickMime();
    if (!mimeType || !navigator.mediaDevices?.getUserMedia) return setError("Voice notes aren't supported in this browser.");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return setError("Allow the microphone to record a voice note.");
    }
    const rec = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64_000 });
    const chunks: Blob[] = [];
    const started = Date.now();
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      setRecording(null);
      setLiveStream(null);
      const duration = Math.min(Date.now() - started, MAX_RECORD_MS);
      if (duration < 500) return;
      const form = new FormData();
      form.set("match", matchId);
      form.set("mode", mode);
      form.set("duration", String(duration));
      form.set("audio", new Blob(chunks, { type: mimeType.split(";")[0] }));
      setVoiceSending(true);
      startSending(async () => {
        const r = await sendVoice(form);
        if (r.ok) await refresh();
        else setError(r.error);
        setVoiceSending(false);
      });
    };
    rec.start();
    recorder.current = rec;
    setRecording(started);
    setLiveStream(stream);
    setTimeout(() => rec.state === "recording" && rec.stop(), MAX_RECORD_MS);
  };

  const [now, setNow] = useState(0);
  useEffect(() => {
    if (recording === null) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [recording]);

  return (
    <div className="flex min-h-dvh flex-col">
      <div className="sticky top-0 z-10 flex items-center gap-2 bg-[rgb(20_11_36/0.82)] px-4 py-2.5 backdrop-blur-lg">
        <Link href="/chats" aria-label="Back to chats" className="btn size-12 rounded-full p-0">
          {ic(BACK)}
        </Link>
        {other.photo ? (
          <img src={other.photo} alt="" className="size-10 rounded-full object-cover" />
        ) : (
          <span className="grid size-10 place-items-center rounded-full font-bold text-plum" style={{ background: "var(--grad)" }}>
            {other.name.slice(0, 1).toUpperCase()}
          </span>
        )}
        <b className="flex-1 truncate">{other.name}</b>
        <Link href={`/games?match=${matchId}`} aria-label={`Play a game with ${other.name}`} className="btn size-12 rounded-full p-0">
          {ic(GAME)}
        </Link>
        <button
          type="button"
          onClick={() => call(matchId)}
          disabled={!canCall || busy}
          aria-label={canCall ? `Voice call ${other.name}` : "Voice calls open once you've both started chatting"}
          title={canCall ? undefined : "Calls open once you've both started chatting"}
          className="btn size-12 rounded-full p-0"
        >
          {ic(PHONE)}
        </button>
        <button type="button" onClick={() => setSafety(true)} aria-label={`Report, block or unmatch ${other.name}`} className="btn size-12 rounded-full p-0">
          {ic(FLAG)}
        </button>
      </div>
      {safety && <SafetySheet targetId={other.userId} name={other.name} matchId={matchId} onClose={() => setSafety(false)} />}

      <div className="flex flex-col gap-2 px-4 pt-2">
        <div className="flex flex-wrap gap-2" role="group" aria-label="New messages disappear">
          {(
            [
              ["24h", "24 hours after sending"],
              ["once", "After one view"],
            ] as const
          ).map(([v, l]) => (
            <button
              key={v}
              type="button"
              aria-pressed={mode === v}
              // The recording is sent with the mode it started with, so don't let it change midway.
              disabled={recording !== null}
              onClick={() => setMode(v)}
              className="btn px-[15px] py-2 text-[13px] aria-pressed:border-text aria-pressed:bg-text aria-pressed:text-plum"
            >
              {l}
            </button>
          ))}
        </div>
        <p className="text-[13px] text-mute">
          Screenshots can&apos;t be fully blocked in a browser. Chats carry your name as a watermark and hide when you leave the app.
        </p>
      </div>

      <div
        className="relative flex flex-1 flex-col gap-2 overflow-hidden px-4 py-3 select-none [-webkit-touch-callout:none]"
        onContextMenu={(e) => e.preventDefault()}
        onCopy={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
      >
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -rotate-[18deg] scale-150 overflow-hidden text-[13px] leading-[3] font-semibold [word-spacing:20px] opacity-[0.07]">
          {`${props.watermark} private `.repeat(80)}
        </div>
        {messages.length === 0 && <p className="m-auto text-center text-mute">Either of you can say hi first. Messages disappear after 24 hours.</p>}
        {messages.map((m) => {
          const mine = m.sender === myId;
          const bubble = `relative max-w-[80%] rounded-[22px] px-4 py-[11px] break-words ${
            mine ? "self-end rounded-br-md text-plum" : "self-start rounded-bl-md bg-white/10"
          }`;
          const style = mine ? { background: "var(--grad)" } : undefined;
          if (m.mode === "once" && !mine) {
            return (
              <button
                key={m.id}
                type="button"
                className={`${bubble} border border-dashed border-cyan text-left text-cyan`}
                onClick={async () => {
                  // A double tap would open it twice: the second finds it gone and shows an error.
                  if (opening.current.has(m.id)) return;
                  opening.current.add(m.id);
                  const r = await openOnce(m.id);
                  setMessages((prev) => prev.filter((x) => x.id !== m.id));
                  if (r?.kind === "text") setOpened(r);
                  else if (r?.kind === "voice") play(r.url);
                  else setError("That message is no longer available.");
                }}
              >
                {m.kind === "voice" ? "Play voice note once" : "Tap to view once"}
                <small className="block text-[11px] opacity-70">Disappears after one view</small>
              </button>
            );
          }
          return (
            <div key={m.id} className={bubble} style={style}>
              {m.mode === "once" ? (
                m.kind === "voice" ? "View-once voice note sent" : "View-once message sent"
              ) : m.kind === "voice" ? (
                <button
                  type="button"
                  className="font-semibold underline-offset-2 hover:underline"
                  onClick={async () => {
                    const url = await voiceUrl(m.id);
                    if (url) play(url, m.id);
                    else setError("That voice note is no longer available.");
                  }}
                >
                  <span className="flex items-center gap-2.5">
                    <span aria-hidden="true">{playing?.id === m.id ? "❚❚" : "▶"}</span>
                    <VoiceBars seed={m.id} progress={playing?.id === m.id ? playing.progress : 0} />
                    <span className="tabular-nums">{m.durationMs ? secs(m.durationMs) : ""}</span>
                    <span className="sr-only">Play voice note</span>
                  </span>
                </button>
              ) : (
                <span className="whitespace-pre-line">{m.body}</span>
              )}
              <small className="block text-[11px] opacity-70">
                {m.mode === "once" ? "Deletes after they view it" : `Deletes in ${hoursLeft(m.expiresAt)} h`}
              </small>
            </div>
          );
        })}
        {voiceSending && (
          <div className="flex items-center gap-2 self-end rounded-[22px] rounded-br-md bg-white/10 px-4 py-[11px] text-mute" role="status">
            <span className="size-3 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" aria-hidden="true" />
            Sending voice note…
          </div>
        )}
        <div ref={endRef} />
      </div>

      {blocked && (
        <div className="px-4">
          <button
            type="button"
            className="btn-alt w-full"
            onClick={() => {
              void blocked.play().catch(() => setError("Couldn't play that voice note."));
              setBlocked(null);
            }}
          >
            ▶ Tap to play voice note
          </button>
        </div>
      )}

      {error ? (
        <p role="alert" className="px-4 font-semibold text-danger">
          {error}
        </p>
      ) : null}

      {recording !== null && liveStream && (
        <div className="mx-3 mb-1 flex items-center gap-3 rounded-full bg-white/10 px-4 py-2" role="status" aria-label="Recording a voice note">
          <span className="size-2.5 flex-none animate-pulse rounded-full bg-coral motion-reduce:animate-none" aria-hidden="true" />
          <span className="font-semibold tabular-nums">{secs(now - recording)}</span>
          <LiveWave stream={liveStream} />
          <span className="ml-auto text-[13px] text-mute">Tap ■ to send</span>
        </div>
      )}

      <form
        className="sticky bottom-0 flex gap-2 bg-bg/80 px-3 pt-2.5 pb-3.5 backdrop-blur-lg"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <input
          className="input min-w-0 flex-1 rounded-full"
          aria-label="Message"
          maxLength={1000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={recording !== null}
          placeholder={recording !== null ? `Recording ${secs(now - recording)}` : "Say something"}
          autoComplete="off"
        />
        <button
          type="button"
          disabled={sending}
          onClick={() => (recording !== null ? recorder.current?.stop() : void startRecording())}
          aria-label={recording !== null ? "Stop and send voice note" : "Record a voice note"}
          className={`btn size-12 flex-none rounded-full p-0 ${recording !== null ? "bg-coral text-plum" : ""}`}
        >
          {ic(recording !== null ? STOP : MIC)}
        </button>
        <button type="submit" disabled={sending || !text.trim()} aria-label="Send" className="btn-main size-12 flex-none rounded-full p-0">
          {ic(UP)}
        </button>
      </form>

      {opened && (
        <div className="fixed inset-0 z-20 flex flex-col justify-end bg-[rgb(8_3_16/0.65)] backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="View-once message">
          <div className="sheet-up relative mx-auto flex w-full max-w-[430px] flex-col gap-4 overflow-hidden rounded-t-[34px] bg-sheet p-7 select-none">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 -rotate-[18deg] scale-150 text-[13px] leading-[3] font-semibold opacity-[0.07]">
              {`${props.watermark} private `.repeat(30)}
            </div>
            <p className="text-[13px] text-mute">View once. This message is already deleted and closes in 15 seconds.</p>
            <p className="text-xl whitespace-pre-line">{opened.body}</p>
            <button type="button" className="btn-alt" onClick={() => setOpened(null)} autoFocus>
              Done
            </button>
          </div>
        </div>
      )}

      {veiled && (
        <div className="fixed inset-0 z-30 grid place-content-center gap-3.5 bg-bg p-8 text-center">
          <h2 className="text-[28px]">Chat hidden</h2>
          <p className="text-mute">We cover chats when you leave the screen.</p>
          <button type="button" className="btn" onClick={() => setVeiled(false)}>
            Show again
          </button>
        </div>
      )}
    </div>
  );
}
