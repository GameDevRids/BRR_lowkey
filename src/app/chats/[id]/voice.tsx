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
          className="w-[3px] rounded-full bg-current transition-opacity duration-150"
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
