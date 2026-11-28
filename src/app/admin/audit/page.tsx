import { istDateTime } from "@/lib/time";
import { redirect } from "next/navigation";
import { Header, Main } from "@/components/ui";
import { requireStaff } from "@/lib/session";
import { AdminNav } from "../ui";

export default async function AuditPage() {
  const { supabase, role } = await requireStaff();
  if (role !== "admin") redirect("/admin");
  const { data } = await supabase.rpc("admin_audit_log", { p_limit: 300 });
  const rows = (data ?? []) as { id: number; actor: string | null; action: string; target: string | null; meta: Record<string, unknown>; at: string }[];
  const short = (u: string | null) => (u ? u.slice(0, 8) : "system");
  return (
    <>
      <Header />
      <Main>
        <AdminNav isAdmin />
        <h2 className="text-[28px]">Audit log</h2>
        <p className="text-[13px] text-mute">Append-only. It can&apos;t be edited or deleted, by anyone. Holds no message text, emails or dates of birth.</p>
        <ol className="flex flex-col gap-1 text-[13px]">
          {rows.map((r) => (
            <li key={r.id} className="rounded-[14px] bg-white/5 px-3 py-2">
              <b>{r.action}</b> · by {short(r.actor)} · on {short(r.target)} · {istDateTime(r.at)}
              {Object.keys(r.meta ?? {}).length > 0 && <span className="block text-mute">{JSON.stringify(r.meta)}</span>}
            </li>
          ))}
        </ol>
      </Main>
    </>
  );
}
