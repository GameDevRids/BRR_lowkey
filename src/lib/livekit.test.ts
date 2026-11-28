import { TokenVerifier } from "livekit-server-sdk";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { callToken, roomFor } = await import("./livekit");

const cfg = { url: "wss://example.livekit.cloud", apiKey: "APItestkey", apiSecret: "secret-secret-secret-secret-secret-1234" };
const CALL = "3f2b7c1e-0000-4000-8000-000000000001";

describe("callToken", () => {
  it("grants one room, microphone only, for 10 minutes", async () => {
    const jwt = await callToken(cfg, CALL, "callee", "Ananya");
    const claims = await new TokenVerifier(cfg.apiKey, cfg.apiSecret).verify(jwt);
    expect(claims.sub).toBe("callee");
    expect(claims.name).toBe("Ananya");
    expect(claims.video).toMatchObject({
      room: roomFor(CALL),
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishData: false,
      roomCreate: false,
      roomList: false,
      roomRecord: false,
      roomAdmin: false,
    });
    expect(claims.video?.canPublishSources).toEqual(["microphone"]);
    expect(Number(claims.exp) - Number(claims.nbf ?? claims.iat)).toBeLessThanOrEqual(600);
  });

  it("never puts a user id, email or phone number in the token", async () => {
    const jwt = await callToken(cfg, CALL, "caller", "Kabir");
    const payload = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString());
    // Only these claims, and each identifying one holds just a role, nickname or call room.
    expect(Object.keys(payload).sort()).toEqual(["exp", "iss", "name", "nbf", "sub", "video"].sort());
    expect(payload.sub).toBe("caller");
    expect(payload.name).toBe("Kabir");
    expect(payload.iss).toBe(cfg.apiKey);
    expect(payload.video.room).toBe(`call-${CALL}`);
    expect(JSON.stringify(payload)).not.toContain("@");
  });

  it("is rejected with the wrong secret", async () => {
    const jwt = await callToken(cfg, CALL, "caller", "Kabir");
    await expect(new TokenVerifier(cfg.apiKey, "another-secret-another-secret-12345").verify(jwt)).rejects.toThrow();
  });
});
