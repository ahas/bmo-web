import { describe, expect, test } from "bun:test";

import { HeardTelling } from "../../../apps/web/app/domain/live-heard";

import type { LiveSocketWord } from "../../../apps/web/shared/live-talk";

// Where the line sounding on a talking device is at the ear, on a clock and a speaker of the test's own.

function telling(delaySeconds = 0) {
  const said: [string, number][] = [];
  const looks: { run: () => void; off: boolean }[] = [];
  const line = { seconds: 0 };
  let now = 0;
  const heard = new HeardTelling({
    seconds: () => line.seconds,
    delaySeconds: () => delaySeconds,
    now: () => now,
    every: (_, run) => {
      const look = { run, off: false };

      looks.push(look);

      return () => void (look.off = true);
    },
    say: (word: LiveSocketWord) => {
      if (word.type === "heard") said.push([word.phase, Math.round(word.second * 100) / 100]);
    }
  });

  return {
    heard,
    said,
    // `times` looks, the speaker going on `sounds` seconds before each.
    pass(times: number, sounds = 0.1) {
      for (let at = 0; at < times; at++) {
        now += 100;
        line.seconds += sounds;
        for (const look of looks) if (!look.off) look.run();
      }
    }
  };
}

describe("where a line is heard", () => {
  test("is said as it begins and then each second while it goes on", () => {
    const t = telling();

    t.heard.sounds(1);
    t.pass(20);

    expect(t.said).toEqual([["playing", 0], ["playing", 1], ["playing", 2]]);
  });

  test("is told standing as the sound runs out, and going on as it comes again", () => {
    const t = telling();

    t.heard.sounds(1);
    t.pass(3);
    t.pass(3, 0);
    t.pass(1);

    expect(t.said).toEqual([["playing", 0], ["paused", 0.3], ["playing", 0.4]]);
  });

  test("stands behind the speaker by the output's delay, before its start at first", () => {
    const t = telling(0.15);

    t.heard.sounds(1);
    t.pass(10);

    expect(t.said).toEqual([["playing", -0.15], ["playing", 0.85]]);
  });

  test("is said again at once where the place leaves what was told", () => {
    const t = telling();

    t.heard.sounds(1);
    t.pass(1, 0.5);

    expect(t.said).toEqual([["playing", 0], ["playing", 0.5]]);
  });

  test("is said no more once ended", () => {
    const t = telling();

    t.heard.sounds(1);
    t.heard.end();
    t.pass(20);
    t.heard.held();

    expect(t.said).toEqual([["playing", 0], ["ended", 0]]);
  });
});
