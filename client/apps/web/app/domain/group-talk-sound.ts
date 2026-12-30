import type { SoundOutput, SoundPiece } from "./live-talk-device";

// The sound of the other seats of a talk of several (docs/web.md, 「The talk of several」): each seat's frames are
// gathered a little and played in their order on the one output, so that the browser's echo cancellation hears all of it.

// A frame's head: the seat, the frame's number among that seat's and the sampling rate, four bytes each.
const HEAD_BYTES = 12;
// How long a seat that was quiet is gathered before it is played, which evens out frames that arrive unevenly.
export const GATHER_SECONDS = 0.08;
// A seat's sound that would be played this far from now is dropped: the talk is not to fall behind.
export const BEHIND_SECONDS = 1.5;
// A seat further ahead than this has its near-silent frames left out, so that it catches up at its next pause.
const CATCH_UP_SECONDS = 0.25;
// The loudest sample a near-silent frame holds, of full scale.
const SILENT_PEAK = 0.01;
// A number this far behind the last played is a late frame; farther, the seat counts anew.
const LATE_FRAMES = 64;

export interface GroupMixer {
  frame: (data: ArrayBuffer) => void;
  /** Stops what a seat still had to say, as it left. */
  drop: (seat: number) => void;
  close: () => void;
}

interface Voice {
  last: number;
  // When the last piece of the seat's ends, on the output's clock.
  until: number;
  playing: Set<SoundPiece>;
}

/** `wake` starts the output again where the device stopped it, whose clock stands still until then. */
export function groupMixer(outputAt: (rate: number) => Pick<SoundOutput, "now" | "piece">, wake: () => void = () => {}): GroupMixer {
  const voices = new Map<number, Voice>();
  const outputs = new Map<number, Pick<SoundOutput, "now" | "piece">>();

  function outputOf(rate: number) {
    const held = outputs.get(rate) ?? outputAt(rate);

    outputs.set(rate, held);

    return held;
  }

  function drop(seat: number): void {
    for (const piece of voices.get(seat)?.playing ?? []) piece.stop();

    voices.delete(seat);
  }

  return {
    frame(data) {
      if (data.byteLength <= HEAD_BYTES || data.byteLength % 2 !== 0) return;

      const head = new DataView(data);
      const [seat, number, rate] = [head.getUint32(0, true), head.getUint32(4, true), head.getUint32(8, true)];
      const voice = voices.get(seat) ?? { last: (number - 1) >>> 0, until: 0, playing: new Set<SoundPiece>() };

      if ((voice.last - number) >>> 0 < LATE_FRAMES) return;

      voice.last = number;
      voices.set(seat, voice);

      wake();

      const samples = Float32Array.from(new Int16Array(data, HEAD_BYTES), (one) => one / 0x8000);
      const output = outputOf(rate);
      const now = output.now();

      const ahead = voice.until - now;

      if (ahead > BEHIND_SECONDS || (ahead > CATCH_UP_SECONDS && samples.every((one) => Math.abs(one) < SILENT_PEAK))) return;

      const piece = output.piece(samples);
      const at = voice.until > now ? voice.until : now + GATHER_SECONDS;

      piece.start(at, () => voice.playing.delete(piece));
      voice.playing.add(piece);
      voice.until = at + piece.duration;
    },
    drop,
    close() {
      for (const seat of [...voices.keys()]) drop(seat);
    }
  };
}
