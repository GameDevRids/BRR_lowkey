import { Logo } from "./logo";

/**
 * The logo intro. It sits in the root layout, which stays mounted while you move
 * between tabs, so it plays on every cold open of the app and never on a tab switch.
 */
export function Intro() {
  return (
    <div className="intro fixed inset-0 z-[65] grid place-content-center justify-items-center gap-3 bg-bg" aria-hidden="true">
      <Logo size={96} draw />
      <span className="disp grad-text text-3xl">lowkey</span>
    </div>
  );
}
