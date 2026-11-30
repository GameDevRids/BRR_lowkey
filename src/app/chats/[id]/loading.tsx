/** A chat while it loads: header, a few bubbles, the message box. */
export default function Loading() {
  return (
    <div className="skeleton flex min-h-dvh flex-col" role="status" aria-label="Loading chat">
      <div className="bar flex items-center gap-2 px-3 pb-2.5">
        <div className="skeleton-block size-11 rounded-full" />
        <div className="skeleton-block size-10 rounded-full" />
        <div className="skeleton-block h-4 w-24 rounded-full" />
      </div>
      <div className="flex flex-1 flex-col gap-2 px-4 py-6">
        <div className="skeleton-block h-14 w-3/5 rounded-[22px]" />
        <div className="skeleton-block h-12 w-1/2 self-end rounded-[22px]" />
        <div className="skeleton-block h-16 w-2/3 rounded-[22px]" />
      </div>
      <div className="skeleton-block mx-3 mb-[max(12px,env(safe-area-inset-bottom))] h-14 rounded-full" />
    </div>
  );
}
