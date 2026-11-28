import { hit, limitKey } from "@/lib/rate-limit";
import { userClient } from "@/lib/supabase/server";

/** DPDP access right: a JSON file of everything we hold about the caller. */
export async function GET() {
  const supabase = await userClient();
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (!uid) return new Response("Sign in first", { status: 401 });
  if (!(await hit(limitKey("export", uid), 5, 86400))) return new Response("Try again tomorrow", { status: 429 });

  const { data, error } = await supabase.rpc("my_data_export");
  if (error || !data) return new Response("Export failed", { status: 500 });
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="lowkey-my-data-${new Date().toISOString().slice(0, 10)}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
