import { joinedBeats, NOTHING_BEATEN, SEAT_REPLACED } from "#shared/live-talk";

import type { LiveBeaten, LiveSocketEvent, LiveSocketWord } from "#shared/live-talk";

// The socket of one live talk as the browser holds it (docs/web.md, 「The live talk's socket」): it is opened again
// where it breaks, and the sound a part may still be cut from is sent again first. A beat each second tells the
// console's server what stood still here, and by its answer whether what is said reaches it.

export interface TalkSocket {
  send: (data: string | ArrayBuffer) => void;
  close: () => void;
  onopen: (() => void) | null;
  onmessage: ((message: { data: unknown }) => void) | null;
  onclose: ((closed: { code: number }) => void) | null;
}

/** A browser's socket to `url`, as a talk holds it. */
export function talkSocket(url: string): TalkSocket {
  const socket = new WebSocket(url);
  socket.binaryType = "arraybuffer";
  const held: TalkSocket = { send: (data) => socket.send(data), close: () => socket.close(), onopen: null, onmessage: null, onclose: null };

  socket.onopen = () => held.onopen?.();
  socket.onmessage = (message) => held.onmessage?.(message);
  socket.onclose = (closed) => held.onclose?.(closed);

  return held;
}

/** What a socket's query says where its talk is ended. */
export const leftWord = (leaving: boolean): string => (leaving ? "&leaving=1" : "");

export interface LinkDeps {
  // A socket told that the first sample it will be sent is sample `at` of all the talk's sound, and whether the talk
  // is ended and the socket kept for its last words.
  socket: (at: number, leaving: boolean) => TalkSocket;
  after: (ms: number, run: () => void) => () => void;
  now: () => number;
  event: (event: LiveSocketEvent) => void;
  // A binary frame of the socket's, where the talk is sent sound over it.
  heard?: (data: ArrayBuffer) => void;
  // The talk cannot be carried on; `code` where the console's server said why.
  lost: (code: string | undefined) => void;
  // A socket broke; the one opened in its place hears from the start.
  broke: () => void;
  // Runs every `ms` until called off.
  every: (ms: number, run: () => void) => () => void;
  page: () => { hidden: boolean; offline: boolean };
  // Whether what is said may not be reaching the console's server.
  uneven: (on: boolean) => void;
}

const bytesOf = (samples: Int16Array): ArrayBuffer => new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength).slice().buffer;

const REFUSED = 1008;
// The waits before the first tries, and before each one after them.
const FIRST_RETRIES_MS = [250, 500];
const RETRY_MS = 1_000;
// How long after it broke a talk's socket is still opened again; under the receiver's wait for a lost talk.
export const LIVE_AWAY_MS = 240_000;
export const LIVE_BEAT_MS = 1_000;
// How long a beat goes unanswered, or the first socket unopened, before the connection is uneven.
export const LIVE_UNEVEN_MS = 2_000;
// A socket that stood this long ends the break: `ready` alone does not say the hearing goes on.
export const LIVE_STOOD_MS = 10_000;

export class LiveLink {
  private socket: TalkSocket | null = null;
  private standing = false;
  private closed = false;
  private leaving = false;
  // The sound a part may still be cut from, `from` the sample of this socket its first one is.
  private held: Int16Array[] = [];
  private from = 0;
  // The sample of all the talk's sound the first one held is, which no new socket starts over.
  private at = 0;
  private unsent: LiveSocketWord[] = [];
  private tries = 0;
  private brokeAt: number | null = null;
  private refusal: string | undefined;
  private calledOff: (() => void) | null = null;
  private stood: (() => void) | null = null;
  private readonly startedAt: number;
  private readonly beating: () => void;
  private beats = 0;
  // The beats sent over this socket and not answered, the oldest first.
  private unanswered: { n: number; at: number; said: LiveBeaten }[] = [];
  // What no beat has carried yet.
  private untold: LiveBeaten = { ...NOTHING_BEATEN };
  private tickedAt: number;
  private soundedAt: number | null = null;
  private opened = false;
  // A socket broke, and the one in its place has yet to say it is ready and answer a beat.
  private rejoining = false;
  private ready = false;
  private uneven = false;

  constructor(private readonly deps: LinkDeps) {
    this.startedAt = this.tickedAt = deps.now();
    this.connect();
    this.beating = deps.every(LIVE_BEAT_MS, () => this.tick());
  }

  sound(samples: Int16Array): void {
    this.untold.unmadeMs = Math.max(this.untold.unmadeMs, this.unmadeMs());
    this.soundedAt = this.deps.now();
    this.held.push(samples);

    if (this.standing) this.socket!.send(bytesOf(samples));
  }

  word(word: LiveSocketWord): void {
    if (this.standing) this.socket!.send(JSON.stringify(word));
    else this.unsent.push(word);
  }

  // A word that means nothing to a later socket, so it is not kept for one.
  wordNow(word: LiveSocketWord): void {
    if (this.standing) this.socket!.send(JSON.stringify(word));
  }

  /** The talk is ended and this socket kept for its last words alone, which counts as no talk of the account. */
  leave(): void {
    this.leaving = true;
    this.word({ type: "leaving" });
  }

  close(): void {
    this.closed = true;
    this.beating();
    this.calledOff?.();
    this.stood?.();
    this.socket?.close();
    this.socket = null;
    this.standing = false;
  }

  private unmadeMs(): number {
    return this.soundedAt === null ? 0 : this.deps.now() - this.soundedAt;
  }

  private tick(): void {
    const now = this.deps.now();

    this.untold.sleptMs = Math.max(this.untold.sleptMs, now - this.tickedAt - LIVE_BEAT_MS);
    this.tickedAt = now;

    if (this.overdue() || (!this.opened && now - this.startedAt >= LIVE_UNEVEN_MS)) this.tellUneven(true);

    this.beat();
  }

  // What is to be told is kept while no socket stands.
  private beat(): void {
    const { hidden, offline } = this.deps.page();

    this.untold = joinedBeats(this.untold, { ...NOTHING_BEATEN, unmadeMs: this.unmadeMs(), hidden, offline });

    if (!this.standing) return;

    const n = ++this.beats;
    const said = this.untold;

    this.socket!.send(JSON.stringify({ type: "beat", n, ...this.unansweredAnd(said) }));
    this.unanswered.push({ n, at: this.deps.now(), said });
    this.untold = { ...NOTHING_BEATEN };
  }

  // What the unanswered beats said, joined with `said`.
  private unansweredAnd(said: LiveBeaten): LiveBeaten {
    return joinedBeats(this.unanswered.reduce<LiveBeaten>((all, beat) => joinedBeats(all, beat.said), NOTHING_BEATEN), said);
  }

  private answered(n: number): void {
    this.unanswered = this.unanswered.filter((beat) => beat.n > n);

    if (this.rejoining && !this.ready) return;

    this.rejoining = false;
    if (!this.overdue()) this.tellUneven(false);
  }

  private overdue(): boolean {
    const oldest = this.unanswered[0];

    return oldest !== undefined && this.deps.now() - oldest.at >= LIVE_UNEVEN_MS;
  }

  private tellUneven(on: boolean): void {
    if (this.uneven === on) return;

    this.uneven = on;
    this.deps.uneven(on);
  }

  private drop(to: number): void {
    while (this.held.length > 0 && this.from < to) {
      const first = this.held[0]!;
      const taken = Math.min(first.length, to - this.from);

      if (taken === first.length) this.held.shift();
      else this.held[0] = first.slice(taken);

      this.from += taken;
      this.at += taken;
    }
  }

  private connect(): void {
    const socket = this.deps.socket(this.at, this.leaving);

    this.socket = socket;
    this.refusal = undefined;

    socket.onopen = () => {
      if (this.socket !== socket) return;

      this.standing = true;
      this.opened = true;
      // What was said of the agent's voice goes first, so that the part cut from the sound takes it.
      for (const word of this.unsent.splice(0)) socket.send(JSON.stringify(word));
      for (const samples of this.held) socket.send(bytesOf(samples));
      // Behind the sound held, so that its answer says that arrived.
      if (this.rejoining) this.beat();
    };
    socket.onmessage = (message) => {
      if (this.socket !== socket) return;
      if (message.data instanceof ArrayBuffer) return this.deps.heard?.(message.data);

      const event = JSON.parse(String(message.data)) as LiveSocketEvent;

      if (event.type === "beat") return this.answered(event.n);

      if (event.type === "ready") {
        this.ready = true;
        this.stood = this.deps.after(LIVE_STOOD_MS, () => {
          this.tries = 0;
          this.brokeAt = null;
        });
      }
      if (event.type === "failed") this.refusal = event.code;
      if ((event.type === "part" || event.type === "failed" || event.type === "quiet") && event.to !== undefined) this.drop(event.to);

      this.deps.event(event);
    };
    socket.onclose = ({ code }) => {
      if (this.socket !== socket || this.closed) return;

      this.standing = false;
      this.ready = false;
      this.rejoining = true;
      this.untold = { ...this.unansweredAnd(this.untold), broke: code };
      this.unanswered = [];
      this.tellUneven(true);
      this.stood?.();
      // A new socket counts its samples from the first one it is sent.
      this.from = 0;
      this.deps.broke();

      this.brokeAt ??= this.deps.now();

      const wait = FIRST_RETRIES_MS[this.tries] ?? RETRY_MS;

      if (code === REFUSED || code === SEAT_REPLACED || this.refusal === "unavailable" || this.deps.now() - this.brokeAt + wait > LIVE_AWAY_MS) {
        this.closed = true;
        this.beating();
        this.deps.lost(this.refusal);

        return;
      }

      this.tries++;
      this.calledOff = this.deps.after(wait, () => this.connect());
    };
  }
}
