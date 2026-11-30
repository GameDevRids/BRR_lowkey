/* eslint-disable @next/next/no-img-element -- photos use short-lived signed URLs;
   next/image would fetch and cache them on our server, which we don't want. */

export type CardProfile = {
  nickname: string;
  age: number | null;
  college: string;
  bio: string;
  interests: string[];
  photoUrl: string | null;
};

/** The immersive swipe card from the reference: full-bleed photo, glass info panel. */
export function ProfileCard({ p }: { p: CardProfile }) {
  return (
    <div className="relative h-full min-h-[420px] overflow-hidden rounded-card bg-card shadow-[0_24px_60px_rgb(0_0_0/0.55),inset_0_1px_0_0_rgb(255_255_255/0.22)] ring-1 ring-white/12 select-none">
      {p.photoUrl ? (
        <img src={p.photoUrl} alt="" className="absolute inset-0 size-full object-cover" draggable={false} />
      ) : (
        <div
          className="absolute inset-0 grid place-items-center text-[160px] font-bold text-white/85"
          style={{ background: "linear-gradient(#37205f, #190d2e)" }}
          aria-hidden="true"
        >
          {p.nickname.slice(0, 1).toUpperCase()}
        </div>
      )}
      <div className="absolute inset-x-2.5 bottom-2.5 flex flex-col gap-2 rounded-box border border-white/15 bg-[rgb(10_9_16/0.74)] p-[18px] shadow-[inset_0_1px_0_0_rgb(255_255_255/0.2)]">
        <h2 className="text-[32px]">
          {p.nickname}
          {p.age !== null ? `, ${p.age}` : ""}
        </h2>
        <div className="text-[13px] text-mute">{p.college}, verified student</div>
        {p.bio ? <p className="whitespace-pre-line">{p.bio}</p> : null}
        {p.interests.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {p.interests.map((t) => (
              <span key={t} className="chip">
                {t}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
