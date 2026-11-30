"use client";
/* eslint-disable @next/next/no-img-element -- photos use short-lived signed URLs */

import { useState } from "react";

/**
 * A round photo in a fixed-size box: a glass shimmer holds the space until the
 * photo has loaded, then the photo fades in, so text beside it never moves.
 */
export function Avatar({ src, name, size = 44 }: { src: string | null; name: string; size?: number }) {
  const [loaded, setLoaded] = useState(false);
  const box = { width: size, height: size };
  if (!src) {
    return (
      <span className="grid flex-none place-items-center rounded-full font-bold text-plum" style={{ ...box, background: "var(--grad)", fontSize: size * 0.42 }}>
        {name.slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return (
    <span className="relative flex-none overflow-hidden rounded-full bg-white/10 shadow-[inset_0_1px_0_0_rgb(255_255_255/0.22)]" style={box}>
      {!loaded && <span aria-hidden="true" className="absolute inset-0 animate-pulse bg-white/10 motion-reduce:animate-none" />}
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        onLoad={() => setLoaded(true)}
        // A cached photo can finish loading before React is listening, so check on mount too.
        ref={(el) => {
          if (el?.complete && el.naturalWidth > 0) setLoaded(true);
        }}
        className={`size-full object-cover transition-opacity duration-300 motion-reduce:transition-none ${loaded ? "opacity-100" : "opacity-0"}`}
      />
    </span>
  );
}
