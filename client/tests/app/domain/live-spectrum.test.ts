import { describe, expect, test } from "bun:test";

import { agentVoice, micVoice, SPECTRUM_FFT, SPECTRUM_POINTS } from "../../../apps/web/app/domain/live-spectrum";

import type { SoundTap } from "../../../apps/web/app/domain/live-spectrum";

// The spectrum of a live talk, over a context whose output is heard 0.2 s after its time and a tone that stands in it
// from 1 s to 1.5 s. The agent's picture is read 1/30 s ahead of what is heard, for the time drawing takes.
const RATE = 48_000;
const DELAY = 0.2;

const DRAWING = 1 / 30;

function tap(currentTime: number, state: AudioContextState = "running", ...pitches: number[]): SoundTap & { heard: () => number } {
  const tones = pitches.length > 0 ? pitches : [440];
  const tone = (time: number): number =>
    time >= 1 && time < 1.5 ? tones.reduce((sum, hz) => sum + 0.1 * Math.sin(2 * Math.PI * hz * time), 0) : 0;

  return {
    heard: () => currentTime - DELAY,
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

const lit = (heights: number[]): boolean => Math.max(...heights) > 0;
const peak = (heights: number[]): number => heights.indexOf(Math.max(...heights));

describe("a live talk's spectrum", () => {
  test("lights as the sound is heard, not as it is scheduled, and rests once it ended there", () => {
    // Read at 0.9, 1.05, 1.45 and 1.55 s.
    expect([1.1, 1.25, 1.65, 1.75].map((now) => lit(agentVoice(tap(now - DRAWING)).heard))).toEqual([false, true, true, false]);
    expect(agentVoice(tap(1.75 - DRAWING)).heard).toEqual(new Array(SPECTRUM_POINTS).fill(0));
  });

  test("is followed 150 ms later by its reflection", () => {
    // Read at 1.1, 1.2, 1.6 and 1.7 s.
    const voices = [1.3, 1.4, 1.8, 1.9].map((now) => agentVoice(tap(now - DRAWING)));

    expect(voices.map(({ heard }) => lit(heard))).toEqual([true, true, false, false]);
    expect(voices.map(({ late }) => lit(late))).toEqual([false, true, true, false]);
  });

  test("of the person's voice is of the newest sound", () => {
    expect([1.1, 1.55].map((now) => lit(micVoice(tap(now)).heard))).toEqual([true, false]);
    expect(lit(micVoice(tap(1.55)).late)).toBe(true);
  });

  test("stands a low tone left of a high one", () => {
    const [low, high] = [200, 4000].map((hz) => peak(micVoice(tap(1.3, "running", hz)).heard));

    expect(low).toBeLessThan(SPECTRUM_POINTS / 4);
    expect(high).toBeGreaterThan(SPECTRUM_POINTS / 2);
  });

  test("holds its height between two harmonics of a voice", () => {
    const [low, high] = [200, 400].map((hz) => peak(agentVoice(tap(1.45, "running", hz)).heard));
    const { heard } = agentVoice(tap(1.45, "running", 200, 400));

    expect(Math.min(...heard.slice(low, high! + 1))).toBeGreaterThanOrEqual(0.5 * Math.min(heard[low!]!, heard[high!]!));
  });

  test("is silent where the context stands still", () => {
    expect(lit(agentVoice(tap(1.25, "suspended")).heard)).toBe(false);
  });
});
