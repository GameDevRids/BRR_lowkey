import "server-only";
import { AccessToken, RoomServiceClient, TrackSource } from "livekit-server-sdk";

export type LiveKitConfig = { url: string; apiKey: string; apiSecret: string };

/** LiveKit settings, or null when calls aren't configured (the UI then says so). */
export function liveKitConfig(): LiveKitConfig | null {
  const url = process.env.LIVEKIT_URL;
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!url || !apiKey || !apiSecret || !/^wss:\/\//.test(url)) return null;
  return { url, apiKey, apiSecret };
}

export const roomFor = (callId: string) => `call-${callId}`;

/**
 * A 10-minute token for one call room. Microphone only: no camera, no screen
 * share, no data messages, no recording, can't create or list rooms. The
 * identity is just "caller" or "callee", so LiveKit never sees our user ids,
 * emails or phone numbers; the display name is the nickname.
 */
export async function callToken(cfg: LiveKitConfig, callId: string, role: "caller" | "callee", nickname: string): Promise<string> {
  const at = new AccessToken(cfg.apiKey, cfg.apiSecret, { identity: role, name: nickname, ttl: "10m" });
  at.addGrant({
    room: roomFor(callId),
    roomJoin: true,
    canPublish: true,
    canPublishSources: [TrackSource.MICROPHONE],
    canSubscribe: true,
    canPublishData: false,
    canUpdateOwnMetadata: false,
    roomCreate: false,
    roomList: false,
    roomRecord: false,
    roomAdmin: false,
  });
  return at.toJwt();
}

/** Closes the room so the other person is disconnected too. Best effort. */
export async function closeRoom(cfg: LiveKitConfig, callId: string): Promise<void> {
  const host = cfg.url.replace(/^wss:/, "https:");
  try {
    await new RoomServiceClient(host, cfg.apiKey, cfg.apiSecret).deleteRoom(roomFor(callId));
  } catch {
    // The room may already be gone; the webhook and the sweep close the record.
  }
}
