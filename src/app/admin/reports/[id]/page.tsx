/* eslint-disable @next/next/no-img-element -- evidence uses short-lived signed URLs */
import { istDateTime } from "@/lib/time";
import { notFound } from "next/navigation";
import { Header, Main } from "@/components/ui";
import { requireStaff } from "@/lib/session";
import { serviceClient } from "@/lib/supabase/server";
import { AdminNav, Countdown } from "../../ui";
import { ReportActions } from "./actions-panel";

type Snapshot = {
  captured_at: string;
  profile: { nickname: string; bio: string; interests: string[]; gender: string } | null;
  messages: { from: "reporter" | "reported"; kind: string; mode: string; body: string | null; media: boolean; sent_at: string }[];
};
type Report = {
  id: string;
  reason: string;
  details: string;
  category: string;
  status: string;
  created_at: string;
  due_at: string;
  resolution: string | null;
  reported_ref: string;
  reported_user: string | null;
  reported_status: string | null;
  snapshot: Snapshot | null;
  files: string[] | null;
};

export default async function ReportPage({ params }: PageProps<"/admin/reports/[id]">) {
  const { id } = await params;
  const { supabase, role } = await requireStaff();
  const { data } = await supabase.rpc("admin_report", { p_report: id }); // audited
  if (!data) notFound();
  const r = data as Report;
  // Evidence links last 2 minutes and are made only after the audited read above.
  const { data: signed } = r.files?.length ? await serviceClient().storage.from("evidence").createSignedUrls(r.files, 120) : { data: [] };
  const urls = (signed ?? []).flatMap((s) => (s.signedUrl ? [{ path: s.path ?? "", url: s.signedUrl }] : []));

  return (
    <>
      <Header right={<Countdown due={r.due_at} />} />
      <Main>
        <AdminNav isAdmin={role === "admin"} />
        <h2 className="text-[28px]">Report: {r.reason.replace("_", " ")}</h2>
        <div className="box text-[13px]">
          <p>
            Reported user <b>{r.reported_ref}</b> ({r.reported_status ?? "account deleted"}) · filed {istDateTime(r.created_at)} ·{" "}
            {r.status.replace("_", " ")}
          </p>
          {r.details && <p className="text-base whitespace-pre-line">&ldquo;{r.details}&rdquo;</p>}
          {r.resolution && <p>Resolution: {r.resolution}</p>}
        </div>

        <section className="box">
          <h3 className="text-lg">Profile at the time</h3>
          {r.snapshot?.profile ? (
            <p>
              <b>{r.snapshot.profile.nickname}</b> · {r.snapshot.profile.gender}
              <br />
              {r.snapshot.profile.bio}
              <br />
              <span className="text-mute">{r.snapshot.profile.interests.join(", ")}</span>
            </p>
          ) : (
            <p className="text-mute">No profile captured.</p>
          )}
          {urls.length > 0 && (
            <div className="grid grid-cols-3 gap-2">
              {urls.map((u) =>
                u.path.endsWith(".webp") ? (
                  <img key={u.path} src={u.url} alt="Evidence photo" className="aspect-[4/5] rounded-[14px] object-cover" />
                ) : (
                  <audio key={u.path} src={u.url} controls className="col-span-3 w-full" />
                ),
              )}
            </div>
          )}
        </section>

        <section className="box">
          <h3 className="text-lg">Conversation at the time ({r.snapshot?.messages.length ?? 0})</h3>
          <ol className="flex flex-col gap-2">
            {(r.snapshot?.messages ?? []).map((m, i) => (
              <li key={i} className={`max-w-[85%] rounded-[18px] px-3 py-2 text-[14px] ${m.from === "reported" ? "self-start bg-white/10" : "self-end bg-violet/30"}`}>
                <span className="block text-[11px] text-mute">
                  {m.from} · {istDateTime(m.sent_at)} {m.mode === "once" ? "· view-once" : ""}
                </span>
                {m.kind === "voice" ? "[voice note]" : m.body}
              </li>
            ))}
          </ol>
        </section>

        <ReportActions reportId={r.id} reportedUser={r.reported_user} canBan={r.reported_status !== null && r.reported_status !== "banned"} />
      </Main>
    </>
  );
}
