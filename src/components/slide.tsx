import { ViewTransition, type ReactNode } from "react";

// Links tagged "nav-forward" slide the new page in from the right; "nav-back"
// from the left (see globals.css). Anything else (tab switches, refreshes,
// browser back) doesn't animate. Browsers without View Transitions just navigate.
const DIRECTION = { "nav-forward": "nav-forward", "nav-back": "nav-back", default: "none" };

/** Wrap a page's content so it slides on directional navigation. */
export function Slide({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter={DIRECTION} exit={DIRECTION} default="none">
      {children}
    </ViewTransition>
  );
}
