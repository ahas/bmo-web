// The bars of a live talk's spectrum (docs/web.md, 「Live talk」), read off the latest samples an analyser keeps, so that
// each picture is of the sound at the moment it is heard. Nothing is smoothed over time.

/** How many samples a tap keeps, 0.68 s at 48 kHz: further back than any output's delay. */
export const SPECTRUM_FFT = 32_768;
/** How many bars a spectrum has, from the lowest pitches up. */
export const SPECTRUM_BARS = 24;
const WINDOW = 1024;
const BINS_PER_BAR = 4;

// The decibels spread from an empty bar to a full one.
interface Range {
  floor: number;
  ceiling: number;
}

const AGENT_RANGE: Range = { floor: -65, ceiling: -25 };
// A microphone's sound is quieter, as no gain is applied to it.
const MIC_RANGE: Range = { floor: -75, ceiling: -35 };

/** What tells the time of a sound context's output. */
export type HeardContext = Pick<AudioContext, "currentTime" | "baseLatency" | "outputLatency" | "getOutputTimestamp">;

export interface SoundTap {
  analyser: Pick<AnalyserNode, "getFloatTimeDomainData">;
  context: HeardContext & Pick<AudioContext, "state" | "sampleRate">;
}

/** The context time of the sound that reaches the ear now: behind `currentTime` by the output's delay. */
export function heardTime(context: HeardContext): number {
  const { contextTime, performanceTime } = context.getOutputTimestamp?.() ?? {};
  const at =
    contextTime && performanceTime
      ? contextTime + (performance.now() - performanceTime) / 1000
      : context.currentTime - (context.outputLatency ?? context.baseLatency ?? 0);

  return Math.min(at, context.currentTime);
}

const hann = Float32Array.from({ length: WINDOW }, (_, at) => 0.5 - 0.5 * Math.cos((2 * Math.PI * at) / WINDOW));
const cosines = Float32Array.from({ length: WINDOW }, (_, at) => Math.cos((2 * Math.PI * at) / WINDOW));
const sines = Float32Array.from({ length: WINDOW }, (_, at) => Math.sin((2 * Math.PI * at) / WINDOW));
const samples = new Float32Array(SPECTRUM_FFT);
const windowed = new Float32Array(WINDOW);

// The bars of the window that starts at `from` of the samples read.
function barsAt(from: number, { floor, ceiling }: Range): number[] {
  for (let at = 0; at < WINDOW; at++) windowed[at] = samples[from + at]! * hann[at]!;

  return Array.from({ length: SPECTRUM_BARS }, (_, bar) => {
    let loudest = 0;

    for (let bin = bar * BINS_PER_BAR; bin < (bar + 1) * BINS_PER_BAR; bin++) {
      let real = 0;
      let imaginary = 0;

      for (let at = 0; at < WINDOW; at++) {
        const turn = (at * bin) % WINDOW;

        real += windowed[at]! * cosines[turn]!;
        imaginary -= windowed[at]! * sines[turn]!;
      }

      loudest = Math.max(loudest, Math.hypot(real, imaginary) / WINDOW);
    }

    return Math.min(1, Math.max(0, (20 * Math.log10(loudest) - floor) / (ceiling - floor)));
  });
}

// A context that stands still keeps answering its last sound, which is heard no more.
function bars({ analyser, context }: SoundTap, range: Range, delay: number): number[] {
  if (context.state !== "running") return new Array<number>(SPECTRUM_BARS).fill(0);

  analyser.getFloatTimeDomainData(samples);

  const middle = SPECTRUM_FFT - Math.round(delay * context.sampleRate);

  return barsAt(Math.min(SPECTRUM_FFT - WINDOW, Math.max(0, middle - WINDOW / 2)), range);
}

/** The agent's voice as it is heard now, each bar from nought to one. */
export function agentBars(tap: SoundTap): number[] {
  return bars(tap, AGENT_RANGE, tap.context.currentTime - heardTime(tap.context));
}

/** The person's voice from the newest of it, which the microphone hands over no sooner. */
export function micBars(tap: SoundTap): number[] {
  return bars(tap, MIC_RANGE, 0);
}
