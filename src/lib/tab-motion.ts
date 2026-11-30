// Pure maths for the dock pill and tab swipes (tested in tab-motion.test.ts).
// Positions are in "tabs": 0 = first tab, 1.5 = halfway between the 2nd and 3rd.

export type Spring = { x: number; v: number };

/**
 * One step of a damped spring towards `target` (dt in ms). Slightly
 * under-damped, so the pill overshoots a touch and settles softly.
 */
export function springStep(s: Spring, target: number, dt: number, stiffness = 0.00055, damping = 0.028): Spring {
  const steps = Math.max(1, Math.ceil(dt / 8)); // sub-steps keep it stable on slow frames
  let { x, v } = s;
  for (let i = 0; i < steps; i++) {
    const a = -stiffness * (x - target) - damping * v;
    v += a * (dt / steps);
    x += v * (dt / steps);
  }
  return { x, v };
}

export const settled = (s: Spring, target: number) => Math.abs(s.x - target) < 0.002 && Math.abs(s.v) < 0.00005;

/** How much wider the pill gets while moving (1 = resting), from speed in tabs/ms. */
export const stretchFor = (v: number) => 1 + Math.min(Math.abs(v) * 90, 0.35);

/**
 * Where a page swipe lands. `dx` is the finger's travel in px (negative =
 * towards the next tab), `vx` its speed in px/ms at release. Goes one tab
 * at most, by distance (a third of the width) or a quick flick.
 */
export function snapTab(at: number, dx: number, vx: number, width: number, count: number): number {
  const far = Math.abs(dx) > width / 3;
  const flick = Math.abs(vx) > 0.45 && Math.sign(vx) === Math.sign(dx) && Math.abs(dx) > 16;
  if (!far && !flick) return at;
  return Math.min(count - 1, Math.max(0, at + (dx < 0 ? 1 : -1)));
}

/** Nearest tab to a pill position (dragging the pill itself). */
export const nearestTab = (pos: number, count: number) => Math.min(count - 1, Math.max(0, Math.round(pos)));

/**
 * Has a touch moved enough to be a horizontal tab swipe? Undecided while
 * small; vertical wins ties, so scrolling stays natural.
 */
export function swipeAxis(dx: number, dy: number): "x" | "y" | null {
  if (Math.hypot(dx, dy) < 10) return null;
  return Math.abs(dx) > Math.abs(dy) * 1.3 ? "x" : "y";
}
