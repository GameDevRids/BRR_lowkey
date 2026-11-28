import { WebhookReceiver } from "livekit-server-sdk";
import { liveKitConfig } from "@/lib/livekit";
import { serviceClient } from "@/lib/supabase/server";

const ROOM = /^call-([0-9a-f-]{36})$/;

/**
 * LiveKit webhook (set it in the LiveKit project settings). Signed with the
 * API secret; anything unsigned is refused. Marks a call over when its room
 * closes. Logs nothing about who was in the call.
 */
export async function POST(request: Request) {
  const cfg = liveKitConfig();
  if (!cfg) return new Response("Not found", { status: 404 });
  const body = await request.text();
  let event;
  try {
    event = await new WebhookReceiver(cfg.apiKey, cfg.apiSecret).receive(body, request.headers.get("authorization") ?? undefined);
  } catch {
    return new Response("Unauthorized", { status: 401 });
  }
  const match = event.room?.name ? ROOM.exec(event.room.name) : null;
  if (event.event === "room_finished" && match) {
    await serviceClient().rpc("call_room_finished", { p_call: match[1] });
  }
  return new Response(null, { status: 204 });
}
