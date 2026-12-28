import { exactMessageIdOf } from "#shared/message-ids";
import { consoleBase, routeOf } from "#shared/paths";

import type { ExactMessageId, VoiceBriefing } from "#shared/types";

// The console's side of a phone app that plays the voice briefings itself (docs/phone-app.md): what the page tells
// the app over `window.bmoHost`, and what it takes back. Free of Vue, so it is driven on its own.

/** The object an app places on the page: one JSON object as text each way. */
export interface HostChannel {
  postMessage: (text: string) => void;
  onmessage: ((event: { data?: unknown }) => void) | null;
}

declare global {
  interface Window {
    bmoHost?: HostChannel;
  }
}

/** The app's channel where this page is the top window of one, else null. */
export function hostChannel(): HostChannel | null {
  if (typeof window === "undefined" || window.top !== window.self) return null;

  const host = window.bmoHost;

  return typeof host === "object" && host !== null && typeof host.postMessage === "function" ? host : null;
}

// How long after its first sound, or its end where none is told, a briefing is still handed over.
const HANDED_MS = 30 * 60_000;

const PHASES = ["loading", "playing", "waiting", "paused", "blocked", "ended"] as const;

type Phase = Exclude<(typeof PHASES)[number], "ended">;

/** The briefing the app plays, in the shape the voice service's player draws (its `BriefingShown`). */
export interface AppShown {
  key: string;
  to: string;
  title: string | null;
  phase: Phase;
  play: () => void;
  pause: () => void;
  stop: () => void;
  position: () => { at: number; length: number } | null;
  levels: (into: Uint8Array<ArrayBuffer>) => boolean;
  heard: () => boolean;
}

export interface BriefingHostDeps {
  post: (text: string) => void;
  // Whether a live talk stands in this page.
  talking: () => boolean;
  // Whether this device's briefings are muted.
  muted: () => boolean;
  // The player's state, read by the key of what stands there.
  shown: { key: () => string | null; write: (shown: AppShown | null) => void };
  open: (to: string) => void;
  base: string;
  origin: string;
  now: () => number;
}

export interface Reader {
  user: number | null;
  muted: boolean;
  autoplay: boolean;
  devicesOffAt: number | null;
}

interface Waiting {
  message: Record<string, unknown>;
  // When the briefing it tells of stood, for one that may grow too old before it is sent.
  stood: number | null;
}

const TRIAL_KEY = "trial";

export class BriefingHost {
  private reader: Reader | null = null;
  private waiting: Waiting[] = [];
  // How each briefing was told: `heard` and `done` take no further word.
  private readonly told = new Map<number, "sounding" | "done" | "heard">();
  private hushed = false;
  private holding = false;
  private playing: AppShown | null = null;

  constructor(private readonly deps: BriefingHostDeps) {}

  /** The first word, once the reader's setting is read; what came before it follows. */
  hello(reader: Reader): void {
    if (this.reader !== null) return;

    this.reader = reader;
    this.deps.post(JSON.stringify({ type: "hello", v: 1, user: reader.user, muted: reader.muted, autoplay: reader.autoplay, devicesOffAt: reader.devicesOffAt }));

    // The app takes `hello` for nothing held.
    if (this.hushed) this.send({ type: "hush", on: true });
    if (this.holding) this.send({ type: "hold", on: true });

    for (const { message, stood } of this.waiting.splice(0)) {
      if (stood === null || this.deps.now() - stood <= HANDED_MS) this.send(message);
    }
  }

  /** One of the voice engine's briefing events, `reader` being the account signed in. */
  briefing(phase: "created" | "sounding" | "ended" | "changed", voice: VoiceBriefing, reader: number | null): void {
    // The engine's `speaking` reads as waiting, so the first sound is told by the event's phase.
    const done = phase === "ended" && voice.state === "done";

    if (!(phase === "sounding" || done) || !voice.plays || !voice.spoken || voice.kind === "full") return;

    const stood = voice.soundAt ?? voice.finishedAt ?? this.deps.now();
    const before = this.told.get(voice.id);

    if (before === "heard" || before === "done" || (before === "sounding" && !done) || this.deps.now() - stood > HANDED_MS) return;

    if (before === undefined && ((reader !== null && voice.talkAccount === reader) || this.deps.talking())) {
      this.told.set(voice.id, "heard");
      this.send({ type: "heard", id: voice.id }, stood);

      return;
    }

    this.told.set(voice.id, done ? "done" : "sounding");

    const { id, chatId, messageId, title, kind, durationMs, soundAt, finishedAt } = voice;

    this.send({ type: "hear", id, chatId, messageId, title, kind, durationMs, soundAt, finishedAt, done }, stood);
  }

  silence(chatId: number | null, at: number): void {
    this.send({ type: "silence", chatId, at });
  }

  hush(on: boolean): void {
    if (on === this.hushed) return;

    this.hushed = on;
    if (this.reader !== null) this.send({ type: "hush", on });
  }

  hold(on: boolean): void {
    if (on === this.holding) return;

    this.holding = on;
    if (this.reader !== null) this.send({ type: "hold", on });
  }

  mute(on: boolean): void {
    if (this.reader === null || this.reader.muted === on) return;

    this.reader = { ...this.reader, muted: on };
    this.send({ type: "mute", on });
  }

  autoplay(on: boolean, devicesOffAt: number | null): void {
    if (this.reader === null || (this.reader.autoplay === on && this.reader.devicesOffAt === devicesOffAt)) return;

    this.reader = { ...this.reader, autoplay: on, devicesOffAt };
    this.send({ type: "autoplay", on, devicesOffAt });
  }

  /** What the app said; anything that does not read is dropped. */
  receive(data: unknown): void {
    const said = objectOf(data);

    if (said?.type === "open") this.opened(said.to);
    else if (said?.type === "state") this.state(said);
  }

  /** The player was let go of by whoever else wrote it: the app's briefing stands again. */
  restore(): void {
    if (this.playing !== null) this.deps.shown.write(this.playing);
  }

  /** The close mark, or the login ending: the app stops and the player goes. */
  stop(): void {
    this.send({ type: "stop" });
    this.clear();
  }

  private send(message: Record<string, unknown>, stood: number | null = null): void {
    if (this.reader === null) this.waiting.push({ message, stood });
    else this.deps.post(JSON.stringify(message));
  }

  private clear(): void {
    const shown = this.playing;

    this.playing = null;
    if (shown !== null && this.deps.shown.key() === shown.key) this.deps.shown.write(null);
  }

  private opened(to: unknown): void {
    if (typeof to !== "string" || !to.startsWith("/")) return;

    let url: URL;

    try {
      url = new URL(to, this.deps.origin);
    } catch {
      return;
    }

    if (url.origin !== this.deps.origin || !url.pathname.startsWith(consoleBase(this.deps.base))) return;

    this.deps.open(routeOf(this.deps.base, `${url.pathname}${url.search}${url.hash}`));
  }

  private state(said: Record<string, unknown>): void {
    const { id, phase, at, length, title, chatId } = said;
    const messageId: ExactMessageId | null = exactMessageIdOf(said.messageId);

    if (!isCount(id) || !PHASES.includes(phase as (typeof PHASES)[number]) || !isSeconds(at) || !(length === null || isSeconds(length))) return;
    if (!(title === null || typeof title === "string") || !Number.isSafeInteger(chatId) || (messageId === null && said.messageId !== null)) return;

    const key = `briefing:${id}`;

    if (phase === "ended") {
      if (this.playing?.key === key) this.clear();

      return;
    }

    const heardAt = this.deps.now();
    const press = (type: "play" | "pause") => () => this.send({ type, id });

    this.playing = {
      key,
      to: messageId === null ? `/rooms/${chatId}` : `/rooms/${chatId}?at=${messageId}`,
      title,
      phase: phase as Phase,
      play: press("play"),
      pause: press("pause"),
      stop: () => this.stop(),
      // Read every frame, so a playing sound's place runs on from the second the app said.
      position: () => {
        if (length === null || length <= 0) return null;

        const ran = phase === "playing" ? (this.deps.now() - heardAt) / 1000 : 0;

        return { at: Math.min(length, at + ran), length };
      },
      levels: () => false,
      heard: () => !this.deps.muted()
    };

    // The trial voice keeps the player; this one stands once it has gone.
    if (this.deps.shown.key() !== TRIAL_KEY) this.deps.shown.write(this.playing);
  }
}

function objectOf(data: unknown): Record<string, unknown> | null {
  if (typeof data !== "string") return null;

  try {
    const read: unknown = JSON.parse(data);

    return typeof read === "object" && read !== null && !Array.isArray(read) ? (read as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

function isSeconds(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}
