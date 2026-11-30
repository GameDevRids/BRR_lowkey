// One voice-note player for a whole chat: one note at a time, tap to pause and
// tap again to resume from the same spot. Framework-free so it can be tested.

/** The parts of HTMLAudioElement the player uses (a fake in tests). */
export type AudioLike = {
  play(): Promise<void>;
  pause(): void;
  paused: boolean;
  currentTime: number;
  duration: number;
  onended: ((ev: Event) => unknown) | null;
  ontimeupdate: ((ev: Event) => unknown) | null;
  removeAttribute(name: string): void;
  load(): void;
};

export type Source = { src: string; release?: () => void };
export type PlayerState = { id: string | null; status: "idle" | "loading" | "playing" | "paused"; progress: number };
export type ToggleResult = "playing" | "paused" | "blocked" | "busy" | "gone" | "stale";

export const IDLE: PlayerState = { id: null, status: "idle", progress: 0 };

export class VoicePlayer {
  private audio: AudioLike | null = null;
  private source: Source | null = null;
  private state: PlayerState = IDLE;
  private token = 0; // bumped by stop(): a load that finishes later is ignored
  private disposed = false;

  constructor(
    private readonly makeAudio: (src: string) => AudioLike,
    private readonly onChange: (s: PlayerState) => void,
    private readonly onEnded?: (id: string) => void,
  ) {}

  private set(s: Partial<PlayerState>) {
    this.state = { ...this.state, ...s };
    this.onChange(this.state);
  }

  /**
   * Tap on a note's button. Same note: pause or resume. Another note: stop the
   * current one, load this one (via `load`, which may take a while) and play it.
   */
  async toggle(id: string, load: () => Promise<Source | null>): Promise<ToggleResult> {
    if (this.disposed) return "stale";
    if (this.state.id === id) {
      if (this.state.status === "loading") return "busy"; // double tap while loading
      const a = this.audio;
      if (!a) return "gone";
      if (!a.paused) {
        a.pause();
        this.set({ status: "paused" });
        return "paused";
      }
      return this.start(a);
    }

    this.stop();
    const token = this.token;
    this.set({ id, status: "loading", progress: 0 });
    const source = await load().catch(() => null);
    if (token !== this.token || this.disposed) {
      source?.release?.(); // the person left, or tapped another note, while this loaded
      return "stale";
    }
    if (!source) {
      this.set(IDLE);
      return "gone";
    }
    const a = this.makeAudio(source.src);
    this.audio = a;
    this.source = source;
    a.ontimeupdate = () => a.duration > 0 && this.set({ progress: Math.min(1, a.currentTime / a.duration) });
    a.onended = () => {
      this.set({ status: "paused", progress: 1 });
      this.onEnded?.(id);
    };
    return this.start(a);
  }

  private async start(a: AudioLike): Promise<ToggleResult> {
    this.set({ status: "playing" });
    try {
      await a.play();
      return "playing";
    } catch {
      // Autoplay rules: the network wait used up the tap. Shown as paused; the next tap plays it.
      if (this.audio === a) this.set({ status: "paused" });
      return "blocked";
    }
  }

  /** Pause without losing the place (tab hidden, app switched). */
  pause() {
    if (this.audio && !this.audio.paused) {
      this.audio.pause();
      this.set({ status: "paused" });
    }
  }

  /** Stop and forget the current note (another note, block, unmatch). Cancels a load in flight. */
  stop() {
    this.token++;
    const a = this.audio;
    if (a) {
      a.pause();
      a.ontimeupdate = a.onended = null;
      a.removeAttribute("src");
      a.load(); // drop the buffered audio
    }
    this.source?.release?.();
    this.audio = null;
    this.source = null;
    if (this.state.id !== null) this.set(IDLE);
  }

  /** Leaving the chat: stop, and ignore anything that finishes loading afterwards. */
  dispose() {
    this.stop();
    this.disposed = true;
  }
}
