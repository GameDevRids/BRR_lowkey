import { describe, expect, it, vi } from "vitest";
import { VoicePlayer, type AudioLike, type PlayerState } from "./player";

class FakeAudio implements AudioLike {
  paused = true;
  currentTime = 0;
  duration = 10;
  onended: (() => void) | null = null;
  ontimeupdate: (() => void) | null = null;
  src: string | null;
  blockNextPlay = false;
  constructor(src: string) {
    this.src = src;
  }
  async play() {
    if (this.blockNextPlay) {
      this.blockNextPlay = false;
      throw new Error("NotAllowedError");
    }
    this.paused = false;
  }
  pause() {
    this.paused = true;
  }
  removeAttribute() {
    this.src = null;
  }
  load() {}
}

function setup() {
  const audios: FakeAudio[] = [];
  const states: PlayerState[] = [];
  const player = new VoicePlayer(
    (src) => {
      const a = new FakeAudio(src);
      audios.push(a);
      return a;
    },
    (s) => states.push(s),
  );
  const last = () => states[states.length - 1];
  return { player, audios, last };
}
const source = (src: string) => async () => ({ src });

describe("VoicePlayer", () => {
  it("pauses and resumes the same audio from the same position", async () => {
    const { player, audios, last } = setup();
    expect(await player.toggle("a", source("a.webm"))).toBe("playing");
    audios[0].currentTime = 4;
    audios[0].ontimeupdate?.();
    expect(last()).toEqual({ id: "a", status: "playing", progress: 0.4 });

    expect(await player.toggle("a", source("a.webm"))).toBe("paused");
    expect(audios[0].paused).toBe(true);
    expect(await player.toggle("a", source("a.webm"))).toBe("playing");
    expect(audios).toHaveLength(1); // no new audio: it resumed
    expect(audios[0].currentTime).toBe(4);
  });

  it("plays only one note at a time", async () => {
    const { player, audios, last } = setup();
    await player.toggle("a", source("a.webm"));
    await player.toggle("b", source("b.webm"));
    expect(audios[0].paused).toBe(true);
    expect(audios[0].src).toBeNull(); // released
    expect(audios[1].paused).toBe(false);
    expect(last().id).toBe("b");
  });

  it("never plays a note that finishes loading after the chat was left", async () => {
    const { player, audios, last } = setup();
    let finish!: (s: { src: string }) => void;
    const release = vi.fn();
    const pending = player.toggle("a", () => new Promise((r) => (finish = (s) => r({ ...s, release }))));
    expect(last().status).toBe("loading");
    player.dispose(); // back button, route change or unmount mid-load
    finish({ src: "a.webm" });
    expect(await pending).toBe("stale");
    expect(audios).toHaveLength(0);
    expect(release).toHaveBeenCalled(); // the downloaded file is freed
    expect(last()).toEqual({ id: null, status: "idle", progress: 0 });
  });

  it("ignores a slow load when another note was tapped meanwhile", async () => {
    const { player, audios } = setup();
    let finish!: (s: { src: string }) => void;
    const slow = player.toggle("a", () => new Promise((r) => (finish = r)));
    await player.toggle("b", source("b.webm"));
    finish({ src: "a.webm" });
    expect(await slow).toBe("stale");
    expect(audios.map((a) => a.src)).toEqual(["b.webm"]);
  });

  it("ignores double taps while loading", async () => {
    const { player } = setup();
    let finish!: (s: { src: string }) => void;
    const load = vi.fn(() => new Promise<{ src: string }>((r) => (finish = r)));
    const first = player.toggle("a", load);
    expect(await player.toggle("a", load)).toBe("busy");
    finish({ src: "a.webm" });
    expect(await first).toBe("playing");
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("when the browser blocks autoplay, shows paused and the next tap plays", async () => {
    const audios: FakeAudio[] = [];
    let last: PlayerState | null = null;
    const player = new VoicePlayer(
      (src) => {
        const a = new FakeAudio(src);
        a.blockNextPlay = true;
        audios.push(a);
        return a;
      },
      (s) => (last = s),
    );
    expect(await player.toggle("a", source("a.webm"))).toBe("blocked");
    expect(last!.status).toBe("paused");
    expect(await player.toggle("a", source("a.webm"))).toBe("playing");
    expect(audios).toHaveLength(1);
  });

  it("pause() keeps the place; stop() forgets the note", async () => {
    const { player, audios, last } = setup();
    await player.toggle("a", source("a.webm"));
    player.pause();
    expect(last().status).toBe("paused");
    expect(await player.toggle("a", source("a.webm"))).toBe("playing");
    player.stop();
    expect(last()).toEqual({ id: null, status: "idle", progress: 0 });
    expect(audios[0].paused).toBe(true);
  });

  it("a missing note (expired or deleted) goes back to idle", async () => {
    const { player, last } = setup();
    expect(await player.toggle("a", async () => null)).toBe("gone");
    expect(last().status).toBe("idle");
  });
});
