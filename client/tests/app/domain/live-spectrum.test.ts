import { describe, expect, test } from "bun:test";

import { agentBars, micBars, SPECTRUM_BARS, SPECTRUM_FFT } from "../../../apps/web/app/domain/live-spectrum";

import type { SoundTap } from "../../../apps/web/app/domain/live-spectrum";

// The bars of a live talk's spectrum, over a context whose output is heard 0.2 s after its time and a tone that
// stands in it from 1 s to 1.5 s.
const RATE = 48_000;
const DELAY = 0.2;
const tone = (time: number): number => (time >= 1 && time < 1.5 ? 0.2 * Math.sin(2 * Math.PI * 440 * time) : 0);

function tap(currentTime: number, state: AudioContextState = "running"): SoundTap {
  return {
    analyser: {
      getFloatTimeDomainData: (into) => {
        for (let at = 0; at < SPECTRUM_FFT; at++) into[at] = tone(currentTime - (SPECTRUM_FFT - at) / RATE);
      }
    },
    context: {
      currentTime,
      sampleRate: RATE,
      state,
      baseLatency: 0,
      outputLatency: DELAY,
      getOutputTimestamp: () => ({ contextTime: 0, performanceTime: 0 })
    }
  };
}

const loudest = (bars: number[]): number => Math.max(...bars);

describe("a live talk's spectrum", () => {
  test("lights as the sound is heard, not as it is scheduled, and rests once it ended there", () => {
    // Heard at 0.9, 1.05, 1.45 and 1.55 s.
    expect([1.1, 1.25, 1.65, 1.75].map((now) => loudest(agentBars(tap(now))) > 0)).toEqual([false, true, true, false]);
    expect(agentBars(tap(1.75))).toEqual(new Array(SPECTRUM_BARS).fill(0));
  });

  test("of the person's voice is of the newest sound", () => {
    expect([1.1, 1.55].map((now) => loudest(micBars(tap(now))) > 0)).toEqual([true, false]);
  });

  test("is silent where the context stands still", () => {
    expect(loudest(agentBars(tap(1.25, "suspended")))).toBe(0);
  });
});
