import { Header, Main } from "@/components/ui";

/** The chat list while it loads: same rows and 44 px avatars, so nothing jumps. */
export default function Loading() {
  return (
    <>
      <Header />
      <Main>
        <div className="skeleton flex flex-col gap-2" role="status" aria-label="Loading chats">
          <div className="skeleton-block mb-1.5 h-8 w-28 rounded-full" />
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeleton-block flex items-center gap-3.5 p-3">
              <div className="size-11 rounded-full bg-white/10" />
              <div className="flex flex-col gap-2">
                <div className="h-4 w-28 rounded-full bg-white/10" />
                <div className="h-3 w-40 rounded-full bg-white/[0.07]" />
              </div>
            </div>
          ))}
        </div>
      </Main>
    </>
  );
}
