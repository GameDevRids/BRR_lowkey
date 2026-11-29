"use client";
/* eslint-disable @next/next/no-img-element -- photos use short-lived signed URLs */

import type { RealtimePostgresChangesPayload } from "@supabase/supabase-js";
import type { Room } from "livekit-client";
import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { answerCall, endCall, incomingCaller, startCall, type CallJoin } from "@/app/call/actions";
import { browserClient } from "@/lib/supabase/browser";

type Peer = { name: string; photo: string | null };
type Incoming = Peer & { callId: string };
type Active = Peer & { callId: string; phase: "connecting" | "ringing" | "connected"; since: number | null; muted: boolean };
type CallRow = { id: string; callee: string; status: string };

const CallContext = createContext<{ call: (matchId: string) => void; busy: boolean } | null>(null);

export function useCall() {
  const ctx = use(CallContext);
  if (!ctx) throw new Error("useCall must be used inside CallProvider");
  return ctx;
}

const RING_MS = 45_000;
const fmt = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;

/**
 * Voice calls. Listens for incoming calls (RLS limits the Realtime feed to
 * calls I'm in), shows the ringing sheet, and runs the call through LiveKit.
 * Audio is never recorded or stored.
 */
export function CallProvider({ children }: { children: ReactNode }) {
  const [incoming, setIncoming] = useState<Incoming | null>(null);
  const [active, setActive] = useState<Active | null>(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(0);
  const room = useRef<Room | null>(null);
  const audioBox = useRef<HTMLDivElement>(null);
  const activeId = useRef<string | null>(null);
  // A start or answer request is on its way: ignores double taps.
  const pending = useRef(false);
  // The browser blocked call audio until the person taps (iOS Safari, some Android).
  const [needsTap, setNeedsTap] = useState(false);

  const hangUp = useCallback(async (notifyServer = true) => {
    const id = activeId.current;
    activeId.current = null;
    const r = room.current;
    room.current = null;
    void r?.disconnect(); // also stops the microphone track
    audioBox.current?.replaceChildren();
    setActive(null);
    setNeedsTap(false);
    if (notifyServer && id) await endCall(id);
  }, []);

  const join = useCallback(
    async (j: CallJoin) => {
      pending.current = false;
      if (!j.ok) return setError(j.error);
      if (activeId.current) return;
      activeId.current = j.callId;
      setIncoming((i) => (i?.callId === j.callId ? null : i));
      setActive({ callId: j.callId, name: j.name, photo: j.photo, phase: "connecting", since: null, muted: false });
      // Hanging up while this is still connecting makes the room stale; drop it
      // so the microphone is never left on with no call on screen.
      const stale = (r: Room) => activeId.current !== j.callId || room.current !== r;
      try {
        const { Room, RoomEvent, Track } = await import("livekit-client");
        if (activeId.current !== j.callId) return;
        const r = new Room({ adaptiveStream: false, dynacast: false });
        room.current = r;
        r.on(RoomEvent.TrackSubscribed, (track) => {
          if (track.kind === Track.Kind.Audio) audioBox.current?.append(track.attach());
        });
        r.on(RoomEvent.AudioPlaybackStatusChanged, () => setNeedsTap(!r.canPlaybackAudio));
        r.on(RoomEvent.ParticipantConnected, () => setActive((a) => a && { ...a, phase: "connected", since: Date.now() }));
        r.on(RoomEvent.ParticipantDisconnected, () => void hangUp());
        r.on(RoomEvent.Disconnected, () => void hangUp(false));
        await r.connect(j.url, j.token);
        if (stale(r)) return void r.disconnect();
        const mic = await r.localParticipant.setMicrophoneEnabled(true);
        if (stale(r)) {
          mic?.track?.stop();
          return void r.disconnect();
        }
        if (!r.canPlaybackAudio) setNeedsTap(true);
        const someoneHere = r.remoteParticipants.size > 0;
        setActive((a) => a && { ...a, phase: someoneHere ? "connected" : "ringing", since: someoneHere ? Date.now() : null });
        if (!someoneHere) {
          setTimeout(() => {
            if (activeId.current === j.callId && room.current?.remoteParticipants.size === 0) void hangUp();
          }, RING_MS);
        }
      } catch {
        if (activeId.current !== j.callId) return; // already hung up
        setError("Couldn't connect the call. Check your microphone permission and connection.");
        await hangUp();
      }
    },
    [hangUp],
  );

  const call = useCallback(
    (matchId: string) => {
      if (activeId.current || pending.current) return;
      pending.current = true;
      setError("");
      void startCall(matchId).then(join, () => (pending.current = false));
    },
    [join],
  );

  // Incoming calls and status changes, through RLS-checked Realtime.
  useEffect(() => {
    let supabase: ReturnType<typeof browserClient>;
    try {
      supabase = browserClient();
    } catch {
      return;
    }
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let cancelled = false;
    void supabase.auth.getSession().then(({ data }: { data: { session: { user: { id: string } } | null } }) => {
      const me = data.session?.user.id;
      if (!me || cancelled) return;
      channel = supabase
        .channel(`calls:${me}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "calls", filter: `callee=eq.${me}` }, async (p: RealtimePostgresChangesPayload<CallRow>) => {
          const row = p.new as CallRow;
          if (row.status !== "ringing" || activeId.current || pending.current) return;
          const who = await incomingCaller(row.id);
          if (who) setIncoming({ callId: row.id, ...who });
        })
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "calls" }, (p: RealtimePostgresChangesPayload<CallRow>) => {
          const row = p.new as CallRow;
          if (row.status === "ringing" || row.status === "active") return;
          setIncoming((i) => (i?.callId === row.id ? null : i));
          if (activeId.current === row.id) void hangUp(false);
        })
        .subscribe();
    });
    return () => {
      cancelled = true;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [hangUp]);

  // Stop ringing after 45 seconds.
  useEffect(() => {
    if (!incoming) return;
    const t = setTimeout(() => setIncoming(null), RING_MS);
    return () => clearTimeout(t);
  }, [incoming]);

  useEffect(() => {
    if (!active?.since) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [active?.since]);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(""), 4000);
    return () => clearTimeout(t);
  }, [error]);

  // Leaving the page ends the call.
  useEffect(() => {
    const bye = () => activeId.current && void endCall(activeId.current);
    window.addEventListener("pagehide", bye);
    return () => window.removeEventListener("pagehide", bye);
  }, []);

  const avatar = (p: Peer) =>
    p.photo ? (
      <img src={p.photo} alt="" className="mx-auto size-28 rounded-full object-cover" />
    ) : (
      <span className="mx-auto grid size-28 place-items-center rounded-full bg-white/20 text-5xl font-bold">{p.name.slice(0, 1).toUpperCase()}</span>
    );

  return (
    <CallContext value={{ call, busy: Boolean(active) }}>
      {children}
      <div ref={audioBox} hidden />

      {incoming && !active && (
        <div className="fixed inset-0 z-40 flex flex-col justify-end bg-[rgb(8_3_16/0.65)] backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={`${incoming.name} is calling`}>
          <div className="sheet-up mx-auto flex w-full max-w-[430px] flex-col gap-4 rounded-t-[34px] p-7 text-center text-plum" style={{ background: "var(--grad)" }}>
            {avatar(incoming)}
            <h2 className="text-[34px]">{incoming.name} is calling</h2>
            <p>Voice call in lowkey. Your phone number is never shared.</p>
            <button
              type="button"
              className="btn-alt"
              autoFocus
              onClick={() => {
                if (pending.current) return;
                pending.current = true;
                const id = incoming.callId;
                setIncoming(null);
                void answerCall(id).then(join, () => (pending.current = false));
              }}
            >
              Answer
            </button>
            <button
              type="button"
              className="btn border-plum/30"
              onClick={() => {
                const id = incoming.callId;
                setIncoming(null);
                void endCall(id);
              }}
            >
              Decline
            </button>
          </div>
        </div>
      )}

      {active && (
        <div className="fixed inset-0 z-40 flex flex-col justify-end bg-[rgb(8_3_16/0.65)] backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={`Call with ${active.name}`}>
          <div className="sheet-up mx-auto flex w-full max-w-[430px] flex-col gap-4 rounded-t-[34px] bg-sheet p-7 text-center">
            {avatar(active)}
            <h2 className="text-[34px]">{active.phase === "connected" ? active.name : `Calling ${active.name}`}</h2>
            <p className="text-mute" aria-live="polite">
              {active.phase === "connecting" ? "Connecting…" : active.phase === "ringing" ? "Ringing…" : fmt(now - (active.since ?? now))}
            </p>
            <p className="text-[13px] text-mute">Calls are never recorded. Phone numbers are never shared.</p>
            {needsTap && (
              <button type="button" className="btn-alt" onClick={() => void room.current?.startAudio().then(() => setNeedsTap(false))}>
                Tap to hear {active.name}
              </button>
            )}
            <button
              type="button"
              aria-pressed={active.muted}
              className="btn aria-pressed:bg-white aria-pressed:text-plum"
              onClick={() => {
                const muted = !active.muted;
                void room.current?.localParticipant.setMicrophoneEnabled(!muted);
                setActive({ ...active, muted });
              }}
            >
              {active.muted ? "Unmute" : "Mute"}
            </button>
            <button type="button" className="btn border-0 bg-coral text-plum" onClick={() => void hangUp()}>
              End call
            </button>
          </div>
        </div>
      )}

      {error ? (
        <div role="alert" className="fixed inset-x-5 top-5 z-50 mx-auto max-w-[390px] rounded-full bg-white px-4 py-3 text-center font-semibold text-plum">
          {error}
        </div>
      ) : null}
    </CallContext>
  );
}
