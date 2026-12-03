import { useId } from "react";
import {
  GRAD,
  LOGO_LOOP,
  LOGO_SMALL_CLEFT,
  LOGO_SMALL_OUTLINE,
  LOGO_SMALL_STROKE,
  LOGO_SMALL_TAIL,
  LOGO_STROKE,
  LOGO_TAIL,
} from "@/lib/logo";

/**
 * The lowkey mark: gradient strokes, a faint fill, transparent background and
 * the same soft violet glow as our main buttons. At 24 px and below it draws
 * the simplified, thicker version so the loops don't blur together.
 * Decorative by default (the wordmark beside it says "lowkey"); pass `label`
 * when it stands alone.
 */
export function Logo({ size = 28, label, glow = true, draw = false }: { size?: number; label?: string; glow?: boolean; draw?: boolean }) {
  const id = useId();
  // Favicon sizes only: on screen even a 30 px mark has 60-90 real pixels on phones.
  const small = size <= 24;
  const paint = `url(#${id})`;
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={`flex-none overflow-visible ${draw ? "logo-draw" : ""}`}
      // The button glow (0 8px 28px violet at 35%), scaled to the mark's size.
      style={glow ? { filter: `drop-shadow(0 ${size * 0.08}px ${size * 0.22}px rgb(182 108 255 / 0.35))` } : undefined}
    >
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="4" y1="20" x2="96" y2="80">
          {GRAD.map(([offset, color]) => (
            <stop key={offset} offset={offset} stopColor={color} />
          ))}
        </linearGradient>
      </defs>
      <g
        fill="none"
        stroke={paint}
        strokeLinecap="round"
        strokeLinejoin="round"
        // Beside the bold wordmark (under 64 px) the original line weight looks faint.
        strokeWidth={small ? LOGO_SMALL_STROKE : size < 64 ? LOGO_STROKE * 1.5 : LOGO_STROKE}
      >
        {small ? (
          <>
            <path pathLength={draw ? 1 : undefined} d={LOGO_SMALL_OUTLINE} fill={paint} fillOpacity={0.16} />
            <path pathLength={draw ? 1 : undefined} d={LOGO_SMALL_CLEFT} />
            <path pathLength={draw ? 1 : undefined} d={LOGO_SMALL_TAIL} />
          </>
        ) : (
          <>
            <path pathLength={draw ? 1 : undefined} d={LOGO_LOOP} fill={paint} fillOpacity={0.16} />
            <path pathLength={draw ? 1 : undefined} d={LOGO_TAIL} />
          </>
        )}
      </g>
    </svg>
  );
}
