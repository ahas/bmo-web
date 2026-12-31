import { VOICED_FRAME } from "#shared/live-talk";

import type { SeatOutput, SoundOutput, SoundPiece } from "./live-talk-device";

// The sound of the other seats of a talk of several (docs/web.md, 「The talk of several」): each seat's frames are
// gathered a little and played in their order, each at its own loudness, into the one output, so that the browser's echo
// cancellation hears all of it.

// A frame's head: the seat, the frame's number among that seat's with its voice bit, and the sampling rate, four
// bytes each.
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
const NUMBER_BITS = VOICED_FRAME - 1;
// A voice is marked this long before it is heard, which its sender took to judge it.
const MARK_LEAD_SECONDS = 0.064;
// A mark outlasts its sound by this, so that frames a little apart do not blink it.
const MARK_TAIL_SECONDS = 0.05;
// How long after marked sound that is not near-silent the others still count as sounding.
const LOUD_TAIL_SECONDS = 0.2;

export interface GroupMixer {
  frame: (data: ArrayBuffer) => void;
  /** The seats whose voice reaches the ear now. */
  speaking: () => ReadonlySet<number>;
  /** Whether another seat's voice sounded here just now. */
  loud: () => boolean;
  /** How loud a seat is played, 1 as it was sent; kept for a seat not heard yet or gone. */
  level: (seat: number, gain: number) => void;
  /** Plays nothing of any seat while on, one not heard yet included; the marks go on. */
  silence: (on: boolean) => void;
  /** Whether the voice of a seat heard past these frames is marked. */
  voiced: (seat: number, on: boolean) => void;
  /** Stops what a seat still had to say, as it left. */
  drop: (seat: number) => void;
  // Starts the output again, where sound is to come that is no frame of this mixer's.
  wake: () => void;
  close: () => void;
}

// A marked piece's place on its output's clock.
interface Mark {
  from: number;
  to: number;
  loud: boolean;
}

interface Voice {
  sound: SeatOutput;
  // When what is scheduled now reaches the ear, on the output's clock.
  heard: () => number;
  marks: Mark[];
  last: number;
  // When the last piece of the seat's ends, on the output's clock.
  until: number;
  playing: Set<SoundPiece>;
}

/** `wake` starts the output again where the device stopped it, whose clock stands still until then. */
export function groupMixer(outputOf: (level: number) => SeatOutput, wake: () => void = () => {}): GroupMixer {
  const voices = new Map<number, Voice>();
  const levels = new Map<number, number>();
  let silenced = false;
  const gainAt = (seat: number): number => (silenced ? 0 : (levels.get(seat) ?? 1));
  // The seats whose sound reaches the ear over UDP, marked as the receiver tells.
  const told = new Set<number>();

  function drop(seat: number): void {
    const voice = voices.get(seat);

    if (voice === undefined) return;

    for (const piece of voice.playing) piece.stop();

    voice.sound.close();
    voices.delete(seat);
    told.delete(seat);
  }

  // The seats holding a mark that `covers` the time now heard, those past every tail forgotten.
  function seatsMarked(covers: (mark: Mark, heard: number) => boolean): Set<number> {
    const seats = new Set<number>();

    for (const [seat, voice] of voices) {
      const heard = voice.heard();

      voice.marks = voice.marks.filter((mark) => heard < mark.to + LOUD_TAIL_SECONDS);
      if (voice.marks.some((mark) => covers(mark, heard))) seats.add(seat);
    }

    return seats;
  }

  return {
    frame(data) {
      if (data.byteLength <= HEAD_BYTES || data.byteLength % 2 !== 0) return;

      const head = new DataView(data);
      const [seat, word, rate] = [head.getUint32(0, true), head.getUint32(4, true), head.getUint32(8, true)];
      const number = word & NUMBER_BITS;
      const voice = voices.get(seat) ?? { sound: outputOf(gainAt(seat)), heard: () => 0, marks: [], last: (number - 1) & NUMBER_BITS, until: 0, playing: new Set<SoundPiece>() };

      if (((voice.last - number) & NUMBER_BITS) < LATE_FRAMES) return;

      const output = voice.sound.at(rate);

      voice.heard = output.heard;
      voice.last = number;
      voices.set(seat, voice);

      wake();

      const samples = Float32Array.from(new Int16Array(data, HEAD_BYTES), (one) => one / 0x8000);
      const silent = samples.every((one) => Math.abs(one) < SILENT_PEAK);
      const now = output.now();

      const ahead = voice.until - now;

      if (ahead > BEHIND_SECONDS || (ahead > CATCH_UP_SECONDS && silent)) return;

      const piece = output.piece(samples);
      const at = voice.until > now ? voice.until : now + GATHER_SECONDS;

      piece.start(at, () => voice.playing.delete(piece));
      voice.playing.add(piece);
      voice.until = at + piece.duration;
      if (word >= VOICED_FRAME) voice.marks.push({ from: at, to: voice.until, loud: !silent });
    },
    speaking: () => new Set([...seatsMarked((mark, heard) => heard >= mark.from - MARK_LEAD_SECONDS && heard < mark.to + MARK_TAIL_SECONDS), ...told]),
    loud: () => told.size > 0 || seatsMarked((mark, heard) => mark.loud && heard >= mark.from && heard < mark.to + LOUD_TAIL_SECONDS).size > 0,
    level(seat, gain) {
      levels.set(seat, gain);
      voices.get(seat)?.sound.level(gainAt(seat));
    },
    silence(on) {
      silenced = on;
      for (const [seat, voice] of voices) voice.sound.level(gainAt(seat));
    },
    voiced(seat, on) {
      if (!on) return void told.delete(seat);

      told.add(seat);
      wake();
    },
    drop,
    wake,
    close() {
      for (const seat of [...voices.keys()]) drop(seat);
      told.clear();
    }
  };
}
