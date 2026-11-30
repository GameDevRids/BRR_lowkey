"use client";

import { useEffect, useRef } from "react";

/**
 * Bar heights (0.25-1) for a voice note's waveform, the same every time for
 * the same message. shortcut: decorative, not the real audio's loudness (that
 * would mean downloading and decoding every note); swap in real peaks if wanted.
 */
export function barHeights(seed: string, n = 28): number[] {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return Array.from({ length: n }, (_, i) => {
    h = Math.imul(h ^ (i + 1), 16777619);
    const wave = 0.5 + 0.5 * Math.sin((i / n) * Math.PI); // louder in the middle, like speech
    return Math.round((0.25 + 0.75 * wave * ((h >>> 0) % 1000) / 1000) * 100) / 100;
  });
}

/** A voice note's waveform; bars up to `progress` (0-1) are lit while it plays. */
export function VoiceBars({ seed, progress }: { seed: string; progress: number }) {
  const bars = barHeights(seed);
  return (
    <span className="flex h-6 items-center gap-[2px]" aria-hidden="true">
      {bars.map((b, i) => (
        <i
          key={i}
          className="w-[3px] rounded-full bg-current transition-opacity duration-150 motion-reduce:transition-none"
          style={{ height: `${b * 100}%`, opacity: i / bars.length < progress ? 1 : 0.35 }}
        />
      ))}
    </span>
  );
}

/** Live microphone level while recording, drawn from the same stream that's being recorded. */
export function LiveWave({ stream }: { stream: MediaStream }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);
    const levels: number[] = [];
    let frame = 0;
    const draw = () => {
      const c = canvas.current;
      const g = c?.getContext("2d");
      if (c && g) {
        analyser.getByteTimeDomainData(data);
        let peak = 0;
        for (const v of data) peak = Math.max(peak, Math.abs(v - 128));
        levels.push(Math.min(1, peak / 64));
        if (levels.length > 40) levels.shift();
        g.clearRect(0, 0, c.width, c.height);
        g.fillStyle = "#ff6b8b";
        levels.forEach((l, i) => {
          const bh = Math.max(3, l * c.height);
          g.fillRect(i * 4, (c.height - bh) / 2, 2.5, bh);
        });
      }
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => {
      cancelAnimationFrame(frame);
      void ctx.close();
    };
  }, [stream]);
  return <canvas ref={canvas} width={160} height={28} className="h-7 w-40" aria-hidden="true" />;
}

/**
 * Round play/pause button for a voice note (44 px touch target). The icons
 * morph by cross-fading with a turn (transform and opacity only); a spinner
 * shows while the note loads. `light` is for use on our own gradient bubbles.
 */
export function PlayButton({
  status,
  label,
  onClick,
  light = false,
}: {
  status: "idle" | "loading" | "playing" | "paused";
  label: string;
  onClick: () => void;
  light?: boolean;
}) {
  const playing = status === "playing";
  const loading = status === "loading";
  const icon = "absolute size-5 fill-current transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-busy={loading || undefined}
      className={`relative grid size-11 flex-none place-items-center rounded-full transition-transform active:scale-95 motion-reduce:transition-none ${
        light ? "bg-white text-[#3b1d8f]" : "text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.3),0_4px_14px_rgb(99_102_241/0.4)]"
      }`}
      style={light ? undefined : { background: "var(--grad-primary)" }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className={`${icon} ${playing || loading ? "scale-50 -rotate-90 opacity-0" : "scale-100 opacity-100"}`}>
        <path d="M8.5 6.2v11.6c0 .8.86 1.3 1.55.9l9.6-5.8a1.05 1.05 0 0 0 0-1.8l-9.6-5.8c-.69-.4-1.55.1-1.55.9z" />
      </svg>
      <svg viewBox="0 0 24 24" aria-hidden="true" className={`${icon} ${playing ? "scale-100 opacity-100" : "scale-50 rotate-90 opacity-0"}`}>
        <rect x="6.5" y="5.5" width="4" height="13" rx="1.6" />
        <rect x="13.5" y="5.5" width="4" height="13" rx="1.6" />
      </svg>
      {loading && (
        <span
          aria-hidden="true"
          className="absolute size-6 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none motion-reduce:border-dotted"
        />
      )}
    </button>
  );
}
