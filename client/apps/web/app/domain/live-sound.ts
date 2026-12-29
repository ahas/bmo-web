import type { RoomSessionActs } from "#shared/types";

// The microphone's sound as a live talk sends it (docs/web.md, 「Live talk」): all of it, but silence in the place of
// what is heard while a line of the agent's sounds, until a voice is surely speaking over it.

/** The pause after which the hearing side judges a part ended, and how long it may stand before one is cut anyway. */
export type TalkWaits = NonNullable<RoomSessionActs["liveWaits"]>;

export const LIVE_WAITS: TalkWaits = { silenceMs: 300, patienceMs: 1_200 };

export const PER_MS = 16;
// How late the sound goes while a line sounds: what a voice said before it was sure of is still held.
const HELD_BACK = 300 * PER_MS;

/** Sends as many samples as it is handed, whatever it sends in their place. */
export class MicFeed {
  private held: Int16Array[] = [];
  private length = 0;
  private holding = false;
  // Everything goes as it is heard, a hold only remembered.
  private opened = false;

  constructor(private readonly out: (samples: Int16Array) => void) {}

  frame(samples: Int16Array): void {
    if (!this.holding || this.opened) return this.out(samples);

    this.held.push(samples);
    this.length += samples.length;

    while (this.length - this.held[0]!.length >= HELD_BACK) {
      const first = this.held.shift()!;

      this.length -= first.length;
      this.out(new Int16Array(first.length));
    }
  }

  /** A line of the agent's began to sound. */
  hold(): void {
    this.holding = true;
  }

  /** A voice speaks over the line: what was held back goes as it was heard. */
  pass(): void {
    this.release((samples) => samples);
  }

  /** The line stopped sounding with nobody over it: what was held back was its own sound. */
  quiet(): void {
    this.release((samples) => new Int16Array(samples.length));
  }

  /** While open, nothing is held back; a hold still wanted stands again once closed. */
  open(on: boolean): void {
    this.opened = on;
    if (on) this.send((samples) => samples);
  }

  private release(as: (samples: Int16Array) => Int16Array): void {
    this.holding = false;
    this.send(as);
  }

  private send(as: (samples: Int16Array) => Int16Array): void {
    this.length = 0;

    for (const samples of this.held.splice(0)) this.out(as(samples));
  }
}
