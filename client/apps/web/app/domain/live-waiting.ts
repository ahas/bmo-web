import type { MicFeed } from "./live-sound";
import type { TalkEars } from "./live-talk";

// The small sounds the agent's voice makes while an answer is long in being thought of (docs/web.md, 「Live talk」).

// How long the thinking is silent before the first, the least and the most added to it between two, and how many one
// spell of thinking is given.
export const LIVE_WAITING_FIRST_MS = 6_000;
export const LIVE_WAITING_GAP_MS = 7_000;
export const LIVE_WAITING_SPREAD_MS = 5_000;
export const LIVE_WAITING_MOST = 3;
// How long a stopped sound takes to fade.
const FADE_SECONDS = 0.08;

/** Sounds one of the loaded waiting sounds at a time. */
export interface WaitingPlayer {
  // How many sounds stand loaded.
  count: () => number;
  play: (index: number, ended: () => void) => void;
  stop: () => void;
}

interface WaitingDeps {
  player?: WaitingPlayer;
  feed: Pick<MicFeed, "hold" | "quiet">;
  ears: Pick<TalkEars, "speaking">;
  after: (ms: number, run: () => void) => () => void;
  random: () => number;
}

/** When one talk makes a waiting sound and stops it; the microphone is kept from hearing it. */
export class WaitingSounds {
  private calledOff: (() => void) | null = null;
  private made = 0;
  private sounding: symbol | null = null;
  // The last picked, up to half of them all, which are not picked again yet.
  private readonly recent: number[] = [];

  constructor(private readonly deps: WaitingDeps) {}

  /** The thinking goes on; `silent` while nothing of the answer is on its way. */
  think(silent: boolean): void {
    if (!silent) this.callOff();
    else if (this.calledOff === null && this.made < LIVE_WAITING_MOST) this.arm();
  }

  /** The thinking is over. */
  end(): void {
    this.callOff();
    this.cut();
    this.made = 0;
  }

  /** Stops the sound being made. */
  cut(): void {
    if (this.sounding === null) return;

    this.deps.player!.stop();
    this.release();
  }

  private arm(): void {
    const ms = this.made === 0 ? LIVE_WAITING_FIRST_MS : LIVE_WAITING_GAP_MS + Math.floor(this.deps.random() * LIVE_WAITING_SPREAD_MS);

    this.calledOff = this.deps.after(ms, () => {
      this.calledOff = null;
      this.sound();
    });
  }

  private sound(): void {
    const { player, feed, ears } = this.deps;
    const count = player?.count() ?? 0;

    if (count === 0) return;

    const left = Array.from({ length: count }, (_, index) => index).filter((index) => !this.recent.includes(index));
    const picked = left[Math.floor(this.deps.random() * left.length)]!;
    const made = Symbol();

    this.recent.push(picked);
    this.recent.splice(0, this.recent.length - Math.floor(count / 2));
    this.sounding = made;
    this.made++;
    feed.hold();
    ears.speaking(true);
    player!.play(picked, () => {
      if (this.sounding === made) this.release();
    });

    if (this.made < LIVE_WAITING_MOST) this.arm();
  }

  private release(): void {
    this.sounding = null;
    this.deps.feed.quiet();
    this.deps.ears.speaking(false);
  }

  private callOff(): void {
    this.calledOff?.();
    this.calledOff = null;
  }
}

/** The waiting sounds of a list's address, each at its name under it, loaded as they come and played into `into`. */
export function waitingPlayer(context: AudioContext, into: AudioNode, list: string, signal: AbortSignal): WaitingPlayer {
  const sounds: AudioBuffer[] = [];
  let playing: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  const stop = (): void => {
    if (playing === null) return;

    const { source, gain } = playing;
    const now = context.currentTime;

    playing = null;
    source.onended = null;
    gain.gain.setValueAtTime(1, now);
    gain.gain.linearRampToValueAtTime(0, now + FADE_SECONDS);
    source.stop(now + FADE_SECONDS);
  };

  const asked = async (url: string): Promise<Response> => {
    const answer = await fetch(url, { signal });

    if (!answer.ok) throw new Error(`answered ${answer.status}`);

    return answer;
  };
  // One that does not load is left out of the ones picked from.
  const unloaded = (error: unknown): void => {
    if (!signal.aborted) console.warn("live talk: a waiting sound was not loaded:", error);
  };
  const load = async (): Promise<void> => {
    const names = (await (await asked(list)).json()) as string[];

    await Promise.all(names.map((name) =>
      asked(`${list}/${encodeURIComponent(name)}`)
        .then(async (answer) => void sounds.push(await context.decodeAudioData(await answer.arrayBuffer())))
        .catch(unloaded)));
  };

  void load().catch(unloaded);

  return {
    count: () => sounds.length,
    play(index, ended) {
      stop();

      const source = context.createBufferSource();
      const gain = context.createGain();

      source.buffer = sounds[index]!;
      source.connect(gain);
      gain.connect(into);
      source.onended = () => {
        playing = null;
        ended();
      };
      source.start();
      playing = { source, gain };
    },
    stop
  };
}
