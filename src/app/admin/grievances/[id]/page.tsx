import { istDateTime } from "@/lib/time";
import { notFound } from "next/navigation";
import { Header, Main } from "@/components/ui";
import { requireStaff } from "@/lib/session";
import { AdminNav, Countdown } from "../../ui";
import { GrievanceActions } from "./actions-panel";

type G = {
  id: string;
  ticket: string;
  source: string;
  category: string;
  contact: string | null;
  reference: string | null;
  description: string;
  status: string;
  received_at: string;
  ack_due: string;
  resolve_due: string;
  acknowledged_at: string | null;
  outcome: string | null;
  user_id: string | null;
};

export default async function GrievancePage({ params }: PageProps<"/admin/grievances/[id]">) {
  const { id } = await params;
  const { supabase, role } = await requireStaff();
  const { data } = await supabase.rpc("admin_grievance", { p_id: id }); // audited
  if (!data) notFound();
  const g = data as G;
  return (
    <>
      <Header right={<Countdown due={g.acknowledged_at ? g.resolve_due : g.ack_due} />} />
      <Main>
        <AdminNav isAdmin={role === "admin"} />
        <h2 className="text-[28px]">{g.ticket}</h2>
        <div className="box text-[13px]">
          <p>
            {g.category.replace("_", " ")} · from {g.source} · received {istDateTime(g.received_at)}
          </p>
          <p>
            Acknowledge by {istDateTime(g.ack_due)} {g.acknowledged_at ? "(done)" : ""} · resolve by{" "}
            {istDateTime(g.resolve_due)}
          </p>
          {g.reference && <p>Order reference: {g.reference}</p>}
          {g.contact && <p>Reply to: {g.contact}</p>}
          {g.user_id && <p>Filed by a signed-in user.</p>}
          <p className="text-base whitespace-pre-line">{g.description}</p>
          {g.outcome && <p>Outcome so far: {g.outcome}</p>}
        </div>
        <GrievanceActions id={g.id} acknowledged={Boolean(g.acknowledged_at)} userId={g.user_id} />
      </Main>
    </>
  );
}
