import { describe, expect, test } from "bun:test";

import { LiveGaps } from "../../../apps/web/server/utils/live-gaps";

import type { LiveBeat } from "../../../apps/web/shared/live-talk";

const KEY = "-32:1:1000";

const beat = (said: Partial<LiveBeat> = {}): LiveBeat => ({ n: 1, sleptMs: 0, unmadeMs: 0, hidden: false, offline: false, broke: null, ...said });

// A talk whose sound stopped at 1 s and came back at 10 s, the console's timer on time throughout.
function stopped(): LiveGaps {
  const gaps = new LiveGaps(0);

  for (let now = 0; now <= 10_000; now += 1_000) {
    gaps.tick(now);
    if (now === 1_000 || now === 10_000) gaps.sound(KEY, now);
  }

  return gaps;
}

describe("where a live talk's sound stopped", () => {
  test("is the phone where it slept or its microphone made nothing for half the gap", () => {
    expect(stopped().beat(KEY, beat({ sleptMs: 4_500 }), 10_500)).toMatchObject({ where: "phone", gapMs: 9_000 });
    expect(stopped().beat(KEY, beat({ unmadeMs: 8_000, broke: 1013 }), 10_500)).toMatchObject({ where: "phone" });
  });

  test("is the network where neither end stood still", () => {
    expect(stopped().beat(KEY, beat({ sleptMs: 4_000, broke: 1006 }), 10_500)).toMatchObject({ where: "network", lateMs: 0 });
  });

  test("is the console where it closed the socket before, or its timer ran late, noticed before or after the sound", () => {
    expect(stopped().beat(KEY, beat({ broke: 1011 }), 10_500)).toMatchObject({ where: "console" });

    for (const ticksFirst of [true, false]) {
      const gaps = new LiveGaps(0);

      gaps.tick(0);
      gaps.sound(KEY, 500);
      if (ticksFirst) gaps.tick(8_000);
      gaps.sound(KEY, 8_100);

      expect(gaps.beat(KEY, beat(), 8_200)).toMatchObject({ where: "console", gapMs: 7_600 });
    }
  });

  test("is the console where it started since the talk's sound was last sent", () => {
    const gaps = new LiveGaps(50_000);

    gaps.join(KEY, true, 60_000);
    expect(gaps.beat(KEY, beat(), 60_100)).toBeNull();
    gaps.sound(KEY, 60_200);

    expect(gaps.beat(KEY, beat(), 60_300)).toMatchObject({ where: "console", gapMs: null, uptimeMs: 10_300 });
  });

  test("is told once across the talk's sockets, with what was beaten before the sound came back", () => {
    const gaps = new LiveGaps(0);

    gaps.join(KEY, false, 0);
    gaps.sound(KEY, 1_000);
    gaps.join(KEY, true, 8_000);
    expect(gaps.beat(KEY, beat({ sleptMs: 6_000 }), 8_500)).toBeNull();
    gaps.sound(KEY, 9_000);
    gaps.sound(KEY, 9_100);

    expect(gaps.beat(KEY, beat(), 9_500)).toMatchObject({ where: "phone", gapMs: 8_000 });
    expect(gaps.beat(KEY, beat(), 10_500)).toBeNull();
  });

  test("is not told of a stop under 2 s, nor keeps what was beaten before later sound", () => {
    const gaps = new LiveGaps(0);

    gaps.sound(KEY, 0);
    gaps.beat(KEY, beat({ sleptMs: 9_000 }), 100);
    gaps.sound(KEY, 1_900);
    expect(gaps.beat(KEY, beat(), 2_000)).toBeNull();
    gaps.sound(KEY, 2_100);
    gaps.sound(KEY, 8_000);

    expect(gaps.beat(KEY, beat(), 8_100)).toMatchObject({ where: "network" });
  });
});
