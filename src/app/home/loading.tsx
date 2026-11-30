import { Header, Main } from "@/components/ui";

/** Swipe while it loads: college pills, a card and the three buttons. */
export default function Loading() {
  return (
    <>
      <Header />
      <Main>
        <div className="skeleton flex flex-1 flex-col gap-3.5" role="status" aria-label="Loading people">
          <div className="flex gap-2">
            <div className="skeleton-block h-9 w-36 rounded-full" />
            <div className="skeleton-block h-9 w-24 rounded-full" />
            <div className="skeleton-block h-9 w-24 rounded-full" />
          </div>
          <div className="skeleton-block min-h-[400px] flex-1 rounded-card" />
          <div className="flex items-center justify-center gap-[18px]">
            <div className="skeleton-block size-[60px] rounded-full" />
            <div className="skeleton-block size-[74px] rounded-full" />
            <div className="skeleton-block size-[60px] rounded-full" />
          </div>
        </div>
      </Main>
    </>
  );
}
