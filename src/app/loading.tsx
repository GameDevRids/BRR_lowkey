import { Dock } from "@/components/dock";
import { Header, Main } from "@/components/ui";

/** Shown at once while a page loads on the server, so a tap never looks ignored. */
export default function Loading() {
  return (
    <>
      <Header />
      <Main>
        <div className="flex flex-1 flex-col gap-3.5 motion-safe:animate-pulse" role="status" aria-label="Loading">
          <div className="h-8 w-2/5 rounded-full bg-white/10" />
          <div className="min-h-[300px] flex-1 rounded-card bg-white/[0.06]" />
          <div className="h-12 rounded-full bg-white/[0.06]" />
        </div>
      </Main>
      <Dock />
    </>
  );
}
