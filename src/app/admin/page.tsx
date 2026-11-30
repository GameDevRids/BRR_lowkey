import Link from "next/link";
import { Header, Main } from "@/components/ui";
import { requireStaff } from "@/lib/session";
import { AdminNav, Countdown } from "./ui";

type Item = { kind: "report" | "grievance"; id: string; ref: string; category: string; urgent: boolean; status: string; due_at: string; summary: string };

const LABEL: Record<string, string> = {
  ncii: "Intimate image",
  govt_order: "Government order",
  court_order: "Court order",
  underage: "Possible minor",
  report: "Report",
  content: "Content complaint",
  account: "Account complaint",
  data_rights: "Data rights",
  other: "Other",
};

export default async function AdminQueue() {
  const { supabase, role } = await requireStaff();
  const { data } = await supabase.rpc("admin_queue");
  const items = (data ?? []) as Item[];
  const urgent = items.filter((i) => i.urgent);
  const rest = items.filter((i) => !i.urgent);

  const row = (i: Item) => (
    <li key={`${i.kind}-${i.id}`}>
      <Link href={`/admin/${i.kind === "report" ? "reports" : "grievances"}/${i.id}`} className="surface flex flex-col gap-1 rounded-box p-3">
        <span className="flex items-center justify-between gap-2">
          <b>{LABEL[i.category] ?? i.category}</b>
          <Countdown due={i.due_at} />
        </span>
        <span className="text-[13px] text-mute">
          {i.ref} · {i.status.replace("_", " ")}
        </span>
        <span className="line-clamp-2 text-[13px]">{i.summary}</span>
      </Link>
    </li>
  );

  return (
    <>
      <Header right={<span className="tag">{role.replace("_", " ")}</span>} />
      <Main>
        <AdminNav isAdmin={role === "admin"} />
        <h2 className="text-[28px]">Urgent</h2>
        <p className="text-[13px] text-mute">Intimate images: 2 hours. Government and court orders: 3 hours from receipt. Possible minors first.</p>
        {urgent.length ? <ul className="flex flex-col gap-2">{urgent.map(row)}</ul> : <p className="box">Nothing urgent.</p>}
        <h2 className="text-[28px]">Everything else</h2>
        {rest.length ? <ul className="flex flex-col gap-2">{rest.map(row)}</ul> : <p className="box">Queue is clear.</p>}
      </Main>
    </>
  );
}
