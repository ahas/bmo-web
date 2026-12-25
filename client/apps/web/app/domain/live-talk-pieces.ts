import type { SoundEvents, TalkSpeaker } from "./live-talk";
import type { SoundOutput, SoundPiece } from "./live-talk-device";

// A spoken line played while it is made (docs/web.md, 「Live talk」): its Ogg/Opus pages are decoded as they arrive and
// scheduled one after another on a sound context. An `<audio>` element waits for seconds of sound before it starts.

export const PIECE_RATE = 48_000;
// How much decoded sound starts a line, and how much is gathered again once the sound has run out under it.
const START_SECONDS = 0.2;
const REFILL_SECONDS = 0.4;
// Ahead of the clock, so that the first piece is not clipped and the next does not overlap it.
const LEAD_SECONDS = 0.02;

/** Decodes one Ogg/Opus stream, piece by piece, to mono samples at `PIECE_RATE`. */
export interface PieceDecoder {
  decode: (bytes: Uint8Array) => Promise<Float32Array<ArrayBuffer>>;
  flush: () => Promise<Float32Array<ArrayBuffer>>;
  free: () => void;
}

export interface PieceDeps {
  fetch: (url: string, signal: AbortSignal) => Promise<Response>;
  decoder: () => Promise<PieceDecoder>;
  output: SoundOutput;
  // Plays the lines that are no Ogg/Opus.
  whole: TalkSpeaker;
}

export interface PieceSpeaker extends TalkSpeaker {
  // How many times a line's sound ran out before more of it came.
  readonly dry: number;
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
  private held = false;
  // No more sound is to come, `broken` saying why where it was cut short.
  private complete = false;
  private broken: unknown = null;
  private over = false;
  // The line is the whole player's.
  private handed = false;

  constructor(
    private readonly deps: PieceDeps,
    private readonly events: SoundEvents,
    private readonly ranDry: () => void
  ) {}

  async read(url: string): Promise<void> {
    try {
      const answer = await this.deps.fetch(url, this.abort.signal);

      if (!answer.ok || answer.body === null) throw new Error(`the spoken line was answered ${answer.status}`);
      if (this.over) return;
      if (!answer.headers.get("content-type")?.startsWith("audio/ogg")) return this.handOver(url);

      await this.decode(answer.body);

      if (this.total === 0) throw new Error("the spoken line holds no sound");
    } catch (error) {
      // A line let go aborts its own reading.
      if (this.over) return;

      this.broken = error;
    }

    this.complete = true;
    this.advance();
  }

  hush(): void {
    this.held = true;

    if (this.handed) return this.deps.whole.hush();

    this.halt(this.heardSamples());
  }

  resume(): void {
    this.held = false;

    if (this.handed) return this.deps.whole.resume();

    this.advance();
  }

  stop(): void {
    this.over = true;
    this.abort.abort();

    if (this.handed) return this.deps.whole.stop();

    this.halt(this.heardSamples());
  }

  heardSeconds(): number {
    return this.handed ? this.deps.whole.heardSeconds() : this.heardSamples() / PIECE_RATE;
  }

  private handOver(url: string): void {
    this.handed = true;
    this.abort.abort();
    this.deps.whole.play(url, this.events);

    if (this.held) this.deps.whole.hush();
  }

  private async decode(body: ReadableStream<Uint8Array>): Promise<void> {
    const decoder = await this.deps.decoder();
    const reader = body.getReader();

    try {
      for (let next = await reader.read(); !next.done; next = await reader.read()) this.take(await decoder.decode(next.value));

      this.take(await decoder.flush());
    } finally {
      decoder.free();
    }
  }

  private take(samples: Float32Array<ArrayBuffer>): void {
    if (this.over || samples.length === 0) return;

    // The sound ran out before its `ended` was told.
    if (this.anchor !== null && this.deps.output.now() >= this.anchor + this.queued / PIECE_RATE) this.runOut();

    if (this.starved) {
      this.starved = false;
      this.ranDry();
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

    if (left === 0) {
      if (this.complete) this.finish();

      return;
    }

    if (!this.complete && left < this.need * PIECE_RATE) return;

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
    this.halt(this.from + this.queued);

    if (this.complete) return;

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

    if (this.broken === null) this.events.ended();
    else this.events.failed(this.broken);
  }
}

export function pieceSpeaker(deps: PieceDeps): PieceSpeaker {
  let line: PieceLine | null = null;
  let dry = 0;
  const stop = (): void => line?.stop();

  return {
    play(url, events) {
      stop();
      line = new PieceLine(deps, events, () => dry++);
      void line.read(url);
    },
    hush: () => line?.hush(),
    resume: () => line?.resume(),
    stop,
    heardSeconds: () => line?.heardSeconds() ?? 0,
    close() {
      stop();
      deps.whole.close();
    },
    get dry() {
      return dry;
    }
  };
}
