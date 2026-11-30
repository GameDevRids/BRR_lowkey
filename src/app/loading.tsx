import { Header, Main } from "@/components/ui";

/** Shown at once while a page loads on the server, so a tap never looks ignored. */
export default function Loading() {
  return (
    <>
      <Header />
      <Main>
        <div className="skeleton flex flex-1 flex-col gap-3.5" role="status" aria-label="Loading">
          <div className="skeleton-block h-8 w-2/5 rounded-full" />
          <div className="skeleton-block min-h-[300px] flex-1 rounded-card" />
          <div className="skeleton-block h-12 rounded-full" />
        </div>
      </Main>
    </>
  );
}
