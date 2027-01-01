import type { LiveGap } from "#shared/live-talk";
import type { SoundEvents, TalkSpeaker } from "./live-talk";
import type { SoundOutput, SoundPiece } from "./live-talk-device";

// A spoken line played while it is made (docs/web.md, 「Live talk」): its sound is decoded as it arrives and scheduled
// piece after piece on a sound context. An `<audio>` element waits for seconds of sound before it starts.

export const PIECE_RATE = 48_000;
// How much decoded sound starts a line, and how much is gathered again once the sound has run out under it.
const START_SECONDS = 0.3;
const REFILL_SECONDS = 0.4;
// Ahead of the clock, so that the first piece is not clipped and the next does not overlap it.
const LEAD_SECONDS = 0.02;
const WAV_HEAD_BYTES = 44;
// A line broken off is asked again this often, this many times since it last gave more.
const RETRY_MS = 1_000;
const RETRIES = 20;

// A line's sound that did not come or stopped coming, which asking again may bring.
class LineBroken extends Error {}

/** Decodes one stream, piece by piece, to mono samples at `PIECE_RATE`. */
export interface PieceDecoder {
  decode: (bytes: Uint8Array) => Promise<Float32Array<ArrayBuffer>>;
  flush: () => Promise<Float32Array<ArrayBuffer>>;
  free: () => void;
}

export interface PieceDeps {
  fetch: (url: string, signal: AbortSignal) => Promise<Response>;
  // The decoder of a sound of this type; null where there is none, which fails the line.
  decoder: (type: string) => Promise<PieceDecoder> | null;
  output: Pick<SoundOutput, "now" | "piece">;
  pause?: (ms: number) => Promise<void>;
}

export interface PieceSpeaker extends TalkSpeaker {
  // A line played from the second its listener heard it to elsewhere.
  playFrom: (url: string, events: SoundEvents, seconds: number) => void;
  // How many times a line's sound ran out before more of it came.
  readonly dry: number;
}

/** Decodes the WAV a line grows as while a registered speech service says it: a 44-byte head, then 16-bit mono
 * samples. Read here because `decodeAudioData` takes a whole file alone. */
export function wavDecoder(): PieceDecoder {
  let held = new Uint8Array(0);
  // Input samples one output sample advances by; null until the head is read.
  let step: number | null = null;
  let taken = 0;
  let made = 0;
  let previous = 0;

  // Linear interpolation up to `PIECE_RATE`, carried across the pieces.
  const stretched = (input: Float32Array, last: boolean): Float32Array<ArrayBuffer> => {
    const before = taken;

    taken += input.length;

    if (step === null || taken === 0) return new Float32Array(0);

    const until = last ? Math.round(taken / step) : Math.floor((taken - 1) / step) + 1;
    const out = new Float32Array(Math.max(0, until - made));

    for (let index = 0; index < out.length; index++) {
      const at = (made + index) * step;
      const whole = Math.floor(at);
      const left = whole < before ? previous : input[whole - before]!;
      const right = whole + 1 < taken ? input[whole + 1 - before]! : left;

      out[index] = left + (right - left) * (at - whole);
    }

    made += out.length;
    previous = input.at(-1) ?? previous;

    return out;
  };

  return {
    async decode(bytes) {
      let all = new Uint8Array(held.length + bytes.length);

      all.set(held);
      all.set(bytes, held.length);

      if (step === null) {
        if (all.length < WAV_HEAD_BYTES) {
          held = all;

          return new Float32Array(0);
        }

        const head = new DataView(all.buffer);

        if (head.getUint16(22, true) !== 1 || head.getUint16(34, true) !== 16) throw new Error("the spoken line's WAV is not 16-bit mono");

        step = head.getUint32(24, true) / PIECE_RATE;
        all = all.subarray(WAV_HEAD_BYTES);
      }

      const view = new DataView(all.buffer, all.byteOffset, all.length);
      const samples = Float32Array.from({ length: all.length >> 1 }, (_, index) => view.getInt16(index * 2, true) / 0x8000);

      held = all.slice(samples.length * 2);

      return stretched(samples, false);
    },
    flush: async () => stretched(new Float32Array(0), true),
    free: () => {}
  };
}

class PieceLine {
  private readonly abort = new AbortController();
  private readonly pieces: Float32Array<ArrayBuffer>[] = [];
  private readonly playing = new Set<SoundPiece>();
  // Samples decoded, and how many of them were heard before what is scheduled now.
  private total = 0;
  private from = 0;
  // Samples scheduled since `anchor`; null while nothing sounds.
  private queued = 0;
  private anchor: number | null = null;
  private need = START_SECONDS;
  private starved = false;
  // Where the sound ran out, until it is told: the output's time it ran out at and what had come by then.
  private gap: { ranOut: number; atMs: number; bytes: number; lastAt: number; waitMs?: number } | null = null;
  // The bytes of the present reading, and when the last of them came.
  private bytes = 0;
  private bytesAt = 0;
  private held = false;
  // No more sound is to come, `broken` saying why where it was cut short.
  private complete = false;
  private broken: unknown = null;
  private over = false;

  constructor(
    private readonly deps: PieceDeps,
    private readonly events: SoundEvents,
    private readonly counted: () => void,
    private readonly ranDry: (gap: LiveGap) => void,
    // The second of the line its listener has heard already.
    since = 0
  ) {
    this.from = Math.round(since * PIECE_RATE);
  }

  async read(url: string): Promise<void> {
    const pause = this.deps.pause ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
    let tries = 0;

    for (;;) {
      const before = this.total;

      try {
        if (!(await this.readOnce(url))) return;
        if (this.total === 0) throw new Error("the spoken line holds no sound");

        break;
      } catch (error) {
        // A line let go aborts its own reading.
        if (this.over) return;
        if (this.total > before) tries = 0;

        if (!(error instanceof LineBroken) || tries++ >= RETRIES) {
          this.broken = error;
          break;
        }

        await pause(RETRY_MS);

        if (this.over) return;
      }
    }

    this.complete = true;
    this.advance();
  }

  // The line's sound read from its start to its end; false where it is no longer this line's to read.
  private async readOnce(url: string): Promise<boolean> {
    const answer = await this.deps.fetch(url, this.abort.signal).catch((error: unknown) => {
      throw new LineBroken(`the spoken line was not reached: ${String(error)}`);
    });

    if (!answer.ok || answer.body === null) {
      const said = `the spoken line was answered ${answer.status}`;

      // Not found, and not served, are what a voice engine just started again answers.
      throw answer.status === 404 || answer.status >= 500 ? new LineBroken(said) : new Error(said);
    }

    if (this.over) return false;

    const decoder = this.deps.decoder(answer.headers.get("content-type") ?? "");

    if (decoder === null) throw new Error("the spoken line's sound cannot be decoded");

    await this.decode(answer.body, await decoder);

    return true;
  }

  hush(): void {
    this.tellGap();
    this.held = true;
    this.halt(this.heardSamples());
  }

  resume(): void {
    this.held = false;
    this.advance();
  }

  stop(): void {
    if (!this.over) this.tellGap();

    this.over = true;
    this.abort.abort();
    this.halt(this.heardSamples());
  }

  heardSeconds(): number {
    return this.heardSamples() / PIECE_RATE;
  }

  lineSeconds(): number | null {
    return this.complete && this.broken === null ? this.total / PIECE_RATE : null;
  }

  madeSeconds(): number {
    return this.total / PIECE_RATE;
  }

  private async decode(body: ReadableStream<Uint8Array>, decoder: PieceDecoder): Promise<void> {
    const reader = body.getReader();
    // What an earlier reading already decoded is not said again.
    let known = this.total;
    const take = (samples: Float32Array<ArrayBuffer>): void => {
      const skipped = Math.min(known, samples.length);

      known -= skipped;
      this.take(samples.subarray(skipped));
    };
    const next = () =>
      reader.read().catch((error: unknown) => {
        throw new LineBroken(`the spoken line broke off: ${String(error)}`);
      });

    try {
      this.bytes = 0;

      for (let read = await next(); !read.done; read = await next()) {
        this.arrived(read.value.length);
        take(await decoder.decode(read.value));
      }

      take(await decoder.flush());
    } finally {
      decoder.free();
    }
  }

  private arrived(length: number): void {
    const now = this.deps.output.now();

    if (this.gap !== null && this.gap.waitMs === undefined && this.bytes + length > this.gap.bytes) this.gap.waitMs = Math.max(0, Math.round((now - this.gap.lastAt) * 1000));

    this.bytes += length;
    this.bytesAt = now;
  }

  // The gap the line was in, told as it sounds again or stops.
  private tellGap(): void {
    const gap = this.gap;

    if (gap === null) return;

    this.gap = null;
    this.ranDry({ atMs: gap.atMs, gapMs: Math.max(0, Math.round((this.deps.output.now() - gap.ranOut) * 1000)), bytes: gap.bytes, ...(gap.waitMs === undefined ? {} : { waitMs: gap.waitMs }) });
  }

  private take(samples: Float32Array<ArrayBuffer>): void {
    if (this.over || samples.length === 0) return;

    // The sound ran out before its `ended` was told.
    if (this.anchor !== null && this.deps.output.now() >= this.anchor + this.queued / PIECE_RATE) this.runOut();

    if (this.starved) {
      this.starved = false;
      this.counted();
    }

    this.pieces.push(samples);
    this.total += samples.length;

    if (this.anchor === null) this.advance();
    else this.schedule(samples);
  }

  // Starts or ends the line, as far as what is decoded allows.
  private advance(): void {
    if (this.over || this.held || this.anchor !== null) return;

    const left = this.total - this.from;

    if (left <= 0) {
      if (this.complete) this.finish();

      return;
    }

    if (!this.complete && left < this.need * PIECE_RATE) return;

    this.tellGap();
    this.anchor = this.deps.output.now() + LEAD_SECONDS;
    let before = 0;

    for (const piece of this.pieces) {
      if (before + piece.length > this.from) this.schedule(piece.subarray(Math.max(0, this.from - before)));

      before += piece.length;
    }

    this.events.sounding();
  }

  private schedule(samples: Float32Array<ArrayBuffer>): void {
    const sound = this.deps.output.piece(samples);

    sound.start(this.anchor! + this.queued / PIECE_RATE, () => {
      this.playing.delete(sound);

      if (this.playing.size > 0) return;

      this.runOut();
      this.advance();
    });
    this.playing.add(sound);
    this.queued += samples.length;
  }

  private runOut(): void {
    const ranOut = this.anchor === null ? this.deps.output.now() : this.anchor + this.queued / PIECE_RATE;

    this.halt(this.from + this.queued);

    if (this.complete) return;

    // A gap still untold goes on.
    this.gap ??= { ranOut, atMs: Math.round((this.from * 1000) / PIECE_RATE), bytes: this.bytes, lastAt: this.bytesAt };
    this.starved = true;
    this.need = REFILL_SECONDS;
  }

  // Lets the scheduled sound go, `heard` samples of the line having sounded.
  private halt(heard: number): void {
    for (const sound of this.playing) sound.stop();

    this.playing.clear();
    this.from = heard;
    this.queued = 0;
    this.anchor = null;
  }

  private heardSamples(): number {
    if (this.anchor === null) return this.from;

    return this.from + Math.min(this.queued, Math.max(0, Math.round((this.deps.output.now() - this.anchor) * PIECE_RATE)));
  }

  private finish(): void {
    this.over = true;
    // Nothing came after it ran out, so the line had only ended.
    this.gap = null;

    if (this.broken === null) this.events.ended();
    else this.events.failed(this.broken);
  }
}

export function pieceSpeaker(deps: PieceDeps): PieceSpeaker {
  let line: PieceLine | null = null;
  let dry = 0;
  const stop = (): void => line?.stop();

  const start = (url: string, events: SoundEvents, since?: number): void => {
    stop();
    const counted = (): void => void dry++;

    line = new PieceLine(deps, events, counted, (gap) => events.dry?.(gap), since);
    void line.read(url);
  };

  return {
    play: (url, events) => start(url, events),
    playFrom: (url, events, seconds) => start(url, events, seconds),
    hush: () => line?.hush(),
    resume: () => line?.resume(),
    stop,
    heardSeconds: () => line?.heardSeconds() ?? 0,
    lineSeconds: () => line?.lineSeconds() ?? null,
    madeSeconds: () => line?.madeSeconds() ?? 0,
    close: stop,
    get dry() {
      return dry;
    }
  };
}
