import { describe, expect, test } from "bun:test";

import { GATHER_SECONDS, groupMixer } from "../../../apps/web/app/domain/group-talk-sound";

// The other seats' sound of a talk of several (docs/web.md, 「The talk of several」).

const RATE = 16_000;
const LOUD = 1_000;

// A tenth of a second of the seat's, every sample the frame's number.
function frame(seat: number, number: number, quiet = false, voiced = false): ArrayBuffer {
  const data = new ArrayBuffer(12 + 3_200);
  const head = new DataView(data);

  head.setUint32(0, seat, true);
  head.setUint32(4, voiced ? (number | 0x8000_0000) >>> 0 : number, true);
  head.setUint32(8, RATE, true);
  new Int16Array(data, 12).fill(quiet ? 0 : LOUD + number);

  return data;
}

function output() {
  const played: { number: number; at: number; stopped: boolean }[] = [];
  const clock = { now: 0 };
  const seats: { level: number; closed: boolean }[] = [];
  const mixer = groupMixer((level) => {
    const seat = { level, closed: false };

    seats.push(seat);

    return {
      at: (rate) => ({
        now: () => clock.now,
        heard: () => clock.now,
        piece: (samples) => {
          const piece = { number: Math.round(samples[0]! * 0x8000) - LOUD, at: -1, stopped: false };

          return {
            duration: samples.length / rate,
            start: (at) => void played.push(Object.assign(piece, { at })),
            stop: () => void (piece.stopped = true)
          };
        }
      }),
      level: (gain) => void (seat.level = gain),
      close: () => void (seat.closed = true)
    };
  });

  return { mixer, played, clock, seats };
}

describe("a talk's mixer", () => {
  test("plays a seat in its order though a frame comes late, twice or never", () => {
    const { mixer, played } = output();

    for (const number of [1, 2, 4, 3, 4, 5]) mixer.frame(frame(1, number));

    expect(played.map((one) => one.number)).toEqual([1, 2, 4, 5]);
    expect(played.map((one) => one.at)).toEqual([0, 1, 2, 3].map((after) => expect.closeTo(GATHER_SECONDS + after / 10)));
  });

  test("catches up at a pause once a burst put a seat behind", () => {
    const { mixer, played, clock } = output();

    // Half a second arrives at once, then the clock runs on as silence and speech arrive at their own pace.
    for (let number = 1; number <= 5; number++) mixer.frame(frame(1, number));

    for (let number = 6; number <= 12; number++) {
      clock.now += 0.1;
      mixer.frame(frame(1, number, true));
    }

    clock.now += 0.1;
    mixer.frame(frame(1, 13));

    expect(played.at(-1)!.at - clock.now).toBeLessThan(0.3);
  });

  test("goes on with the other seats where one stops, and counts a seat anew that started over", () => {
    const { mixer, played, clock } = output();

    mixer.frame(frame(1, 500));
    mixer.frame(frame(2, 1));
    // Seat 1 sends no more; seat 2 goes on a while later.
    clock.now = 1;
    mixer.frame(frame(2, 2));
    mixer.drop(1);
    mixer.frame(frame(1, 0));

    expect(played.map((one) => [one.number, one.stopped])).toEqual([[500, true], [1, false], [2, false], [0, false]]);
    expect(played[2]!.at).toBeCloseTo(1 + GATHER_SECONDS);
  });

  test("marks a seat while its marked sound is heard, a little ahead of it and past its end", () => {
    const { mixer, clock } = output();
    const at = (now: number): [number[], boolean] => {
      clock.now = now;

      return [[...mixer.speaking()], mixer.loud()];
    };

    // An unmarked tenth of a second, then a marked one, heard from 0.18 to 0.28.
    mixer.frame(frame(1, 1));
    mixer.frame(frame(1, 2, false, true));

    expect(at(0.1)).toEqual([[], false]);
    // A clock standing still lights nothing early.
    expect(at(0.1)).toEqual([[], false]);
    expect(at(0.12)).toEqual([[1], false]);
    expect(at(0.2)).toEqual([[1], true]);
    expect(at(0.32)).toEqual([[1], true]);
    expect(at(0.4)).toEqual([[], true]);
    expect(at(0.5)).toEqual([[], false]);
  });

  test("keeps a seat's order where its voice bit changes and its number starts over, and unmarks one that left", () => {
    const { mixer, played, clock } = output();
    const last = 0x7fff_ffff;

    mixer.frame(frame(1, last - 1, false, true));
    mixer.frame(frame(1, last));
    mixer.frame(frame(1, 0, false, true));
    mixer.frame(frame(1, last, false, true));

    expect(played.length).toBe(3);
    mixer.frame(frame(2, 1));
    clock.now = 0.1;
    expect([...mixer.speaking()]).toEqual([1]);
    mixer.drop(1);
    expect([...mixer.speaking()]).toEqual([]);
  });

  test("plays a seat as loud as it alone is set, set before its first sound and after it came back", () => {
    const { mixer, seats } = output();

    mixer.level(1, 0);
    mixer.frame(frame(1, 1));
    mixer.frame(frame(2, 1));
    expect(seats.map((one) => one.level)).toEqual([0, 1]);

    mixer.level(2, 1.5);
    mixer.drop(1);
    mixer.frame(frame(1, 2));
    expect(seats.map((one) => [one.level, one.closed])).toEqual([[0, true], [1.5, false], [0, false]]);
  });

  test("plays nothing while silenced, a seat first heard then included, and marks who speaks all the same", () => {
    const { mixer, seats, clock } = output();

    mixer.frame(frame(1, 1, false, true));
    mixer.silence(true);
    mixer.frame(frame(2, 1));
    mixer.level(1, 1.5);
    clock.now = 0.1;
    expect([seats.map((one) => one.level), [...mixer.speaking()]]).toEqual([[0, 0], [1]]);

    mixer.silence(false);
    expect(seats.map((one) => one.level)).toEqual([1.5, 1]);
  });
});
