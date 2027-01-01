// The spectrum of a live talk (docs/web.md, 「Live talk」), read off the latest samples an analyser keeps, so that each
// picture is of the sound at the moment it is heard. Nothing is smoothed over time.

/** How many samples a tap keeps, 0.68 s at 48 kHz: further back than any output's delay. */
export const SPECTRUM_FFT = 32_768;
/** How many heights a spectrum has, from the lowest pitches up. */
export const SPECTRUM_POINTS = 260;
const LOWEST_HZ = 60;
const HIGHEST_HZ = 8000;
const WINDOW_SECONDS = 2048 / 48_000;
// The window is padded with silence to this length, so that neighbouring low pitches do not stand as steps.
const TRANSFORM = 4096;
const LATE_SECONDS = 0.15;
// About two frames: how long a picture takes from being drawn to standing on the screen.
const DRAWING_SECONDS = 1 / 30;
// How far to either side a point's hill looks for peaks: half the widest gap between a voice's harmonics in pitch, and
// within these counts of points.
const HILL_REACH_HZ = 200;
const HILL_REACH_FEWEST = 8;
const HILL_REACH_MOST = 16;
// The share of a height that the hill holds; the point's own loudness ripples on the rest.
const HILL_SHARE = 0.58;
// How far a hill's flank runs down from it, and how high it starts, so that the light slopes between two groups of peaks.
const SLOPE_REACH = 80;
const SLOPE_SHARE = 0.75;
// The height from which a louder sound raises a point less and less.
const KNEE = 0.6;
// What stays of the loudest height everywhere while anything sounds.
const FOOT_SHARE = 0.12;

// A voice falls off towards its high pitches: what each octave above this pitch is raised by.
const TILT_FROM_HZ = 1000;
const TILT_DB_PER_OCTAVE = 4;

// The decibels spread from no height to the full one.
interface Range {
  floor: number;
  ceiling: number;
}

const AGENT_RANGE: Range = { floor: -65, ceiling: -25 };
// A microphone's sound is quieter, as no gain is applied to it. Nor is its noise suppressed, so the floor stands over a
// room's steady noise.
const MIC_RANGE: Range = { floor: -65, ceiling: -35 };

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

const cosines = Float32Array.from({ length: TRANSFORM / 2 }, (_, at) => Math.cos((2 * Math.PI * at) / TRANSFORM));
const sines = Float32Array.from({ length: TRANSFORM / 2 }, (_, at) => Math.sin((2 * Math.PI * at) / TRANSFORM));
const samples = new Float32Array(SPECTRUM_FFT);
const real = new Float32Array(TRANSFORM);
const imaginary = new Float32Array(TRANSFORM);
// One past half the sample rate stays nought, for the reading between two bins at that edge.
const loudness = new Float32Array(TRANSFORM / 2 + 2);

// A radix-2 transform of `real` and `imaginary`, in place.
function transform(): void {
  for (let at = 1, to = 0; at < TRANSFORM; at++) {
    let bit = TRANSFORM >> 1;

    for (; to & bit; bit >>= 1) to ^= bit;
    to ^= bit;

    if (at < to) {
      [real[at], real[to]] = [real[to]!, real[at]!];
      [imaginary[at], imaginary[to]] = [imaginary[to]!, imaginary[at]!];
    }
  }

  for (let length = 2; length <= TRANSFORM; length <<= 1) {
    const half = length >> 1;
    const stride = TRANSFORM / length;

    for (let from = 0; from < TRANSFORM; from += length) {
      for (let at = 0; at < half; at++) {
        const one = from + at;
        const other = one + half;
        const cosine = cosines[at * stride]!;
        const sine = sines[at * stride]!;
        const turnedReal = real[other]! * cosine + imaginary[other]! * sine;
        const turnedImaginary = imaginary[other]! * cosine - real[other]! * sine;

        real[other] = real[one]! - turnedReal;
        imaginary[other] = imaginary[one]! - turnedImaginary;
        real[one] = real[one]! + turnedReal;
        imaginary[one] = imaginary[one]! + turnedImaginary;
      }
    }
  }
}

const mel = (hz: number): number => 1127 * Math.log(1 + hz / 700);
const hertz = (pitch: number): number => 700 * (Math.exp(pitch / 1127) - 1);

const LOWEST_PITCH = mel(LOWEST_HZ);
const PITCH_STEP = (mel(HIGHEST_HZ) - LOWEST_PITCH) / (SPECTRUM_POINTS - 1);
const tilts = Array.from({ length: SPECTRUM_POINTS }, (_, point) => {
  const octaves = Math.log2(hertz(LOWEST_PITCH + PITCH_STEP * point) / TILT_FROM_HZ);

  return TILT_DB_PER_OCTAVE * Math.max(0, octaves);
});
const reaches = Array.from({ length: SPECTRUM_POINTS }, (_, point) => {
  const pitch = LOWEST_PITCH + PITCH_STEP * point;
  const points = HILL_REACH_HZ / (hertz(pitch + PITCH_STEP) - hertz(pitch));

  return Math.round(Math.min(HILL_REACH_MOST, Math.max(HILL_REACH_FEWEST, points)));
});

const clamped = (point: number): number => Math.min(SPECTRUM_POINTS - 1, Math.max(0, point));

// The average around a point, its neighbours weighing less the further they are, down to nought past `reach`.
function around(values: readonly number[], point: number, reach: number): number {
  let sum = 0;
  let weights = 0;

  for (let step = -reach; step <= reach; step++) {
    const weight = 1 + Math.cos((Math.PI * step) / (reach + 1));

    sum += weight * values[clamped(point + step)]!;
    weights += weight;
  }

  return sum / weights;
}

const taper = Float32Array.from({ length: SLOPE_REACH + 1 }, (_, away) => 0.5 + 0.5 * Math.cos((Math.PI * away) / SLOPE_REACH));

// The highest of `values` within `reach` of a point, each counted by what `share` gives for its distance.
function highestAround(values: readonly number[], point: number, reach: number, share?: Float32Array): number {
  let highest = 0;

  for (let at = Math.max(0, point - reach); at <= Math.min(SPECTRUM_POINTS - 1, point + reach); at++) {
    highest = Math.max(highest, values[at]! * (share?.[Math.abs(at - point)] ?? 1));
  }

  return highest;
}

// Each point's own height, raised onto a smooth hill over the peaks around it. The near hill is the highest within
// reach, averaged within the same reach, so it never stands under the point's own height; the hills' flanks run down
// from it.
function onHills(own: readonly number[]): number[] {
  const highest = own.map((_, point) => highestAround(own, point, reaches[point]!));
  const hills = own.map((_, point) => around(highest, point, reaches[point]!));
  const foot = FOOT_SHARE * Math.max(...own);

  return own.map((height, point) => {
    const hill = Math.max(foot, hills[point]!, SLOPE_SHARE * highestAround(hills, point, SLOPE_REACH, taper));

    return HILL_SHARE * hill + (1 - HILL_SHARE) * height;
  });
}

// A height under the knee as it is; above it a curve that nears one, so that a loud peak stays round.
function softened(height: number): number {
  const above = height - KNEE;

  return above <= 0 ? height : KNEE + (1 - KNEE) * Math.tanh(above / (1 - KNEE));
}

// The loudness at a place between two bins.
function between(bin: number): number {
  const below = Math.floor(bin);

  return loudness[below]! + (loudness[below + 1]! - loudness[below]!) * (bin - below);
}

// The heights of the window of `length` samples that starts at `from` of the samples read, its points a mel apart.
function heightsAt(from: number, length: number, rate: number, { floor, ceiling }: Range): number[] {
  real.fill(0);
  imaginary.fill(0);
  for (let at = 0; at < length; at++) real[at] = samples[from + at]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * at) / length));
  transform();
  for (let bin = 0; bin <= TRANSFORM / 2; bin++) loudness[bin] = Math.hypot(real[bin]!, imaginary[bin]!) / length;

  const edge = (point: number): number => (hertz(LOWEST_PITCH + PITCH_STEP * (point - 0.5)) * TRANSFORM) / rate;
  const own = Array.from({ length: SPECTRUM_POINTS }, (_, point) => {
    const low = edge(point);

    if (low > TRANSFORM / 2) return 0;

    const high = Math.min(TRANSFORM / 2, edge(point + 1));
    let loudest = Math.max(between(low), between(high));

    for (let bin = Math.ceil(low); bin <= high; bin++) loudest = Math.max(loudest, loudness[bin]!);

    return softened(Math.max(0, (20 * Math.log10(loudest) + tilts[point]! - floor) / (ceiling - floor)));
  });

  return onHills(own);
}

/** A voice's heights, each from nought to one: as it is heard, and as it was 150 ms before. */
export interface VoiceHeights {
  heard: number[];
  late: number[];
}

// A context that stands still keeps answering its last sound, which is heard no more.
function voice({ analyser, context }: SoundTap, range: Range, delay: number): VoiceHeights {
  if (context.state !== "running") {
    const silent = new Array<number>(SPECTRUM_POINTS).fill(0);

    return { heard: silent, late: silent };
  }

  analyser.getFloatTimeDomainData(samples);

  const rate = context.sampleRate;
  const length = Math.min(TRANSFORM, Math.round(WINDOW_SECONDS * rate));
  const middle = SPECTRUM_FFT - Math.round(delay * rate);
  const from = Math.min(SPECTRUM_FFT - length, Math.max(0, middle - Math.round(length / 2)));
  const before = Math.max(0, from - Math.round(LATE_SECONDS * rate));

  return { heard: heightsAt(from, length, rate, range), late: heightsAt(before, length, rate, range) };
}

/** The agent's voice as it is heard when its picture is seen; `heard` is the context time heard now. */
export function agentVoice(tap: SoundTap & { heard: () => number }): VoiceHeights {
  return voice(tap, AGENT_RANGE, Math.max(0, tap.context.currentTime - tap.heard() - DRAWING_SECONDS));
}

/** The person's voice from the newest of it, which the microphone hands over no sooner. */
export function micVoice(tap: SoundTap): VoiceHeights {
  return voice(tap, MIC_RANGE, 0);
}
