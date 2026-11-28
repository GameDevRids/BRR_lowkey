import { istDateTime } from "@/lib/time";
import { Header, Main } from "@/components/ui";
import { requireStaff } from "@/lib/session";
import { AdminNav } from "../ui";

export default async function FeedbackPage() {
  const { supabase, role } = await requireStaff();
  const { data } = await supabase.rpc("admin_feedback", { p_limit: 200 });
  const items = (data ?? []) as { id: number; body: string; created_at: string }[];
  return (
    <>
      <Header />
      <Main>
        <AdminNav isAdmin={role === "admin"} />
        <h2 className="text-[28px]">Feedback</h2>
        <p className="text-[13px] text-mute">Shown without names. Deleted after a year.</p>
        {items.length === 0 ? (
          <p className="box">No feedback yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {items.map((f) => (
              <li key={f.id} className="box text-[14px]">
                <span className="text-[11px] text-mute">{istDateTime(f.created_at)}</span>
                <p className="whitespace-pre-line">{f.body}</p>
              </li>
            ))}
          </ul>
        )}
      </Main>
    </>
  );
}
