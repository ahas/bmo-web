// The light of a live talk's stage (docs/web.md, 「Live talk」): for each voice a curve over its heights, low pitches at
// the left, and under it a weaker, later one like a reflection in water.
import { SPECTRUM_POINTS } from "./live-spectrum";

import type { VoiceHeights } from "./live-spectrum";

export type Rgb = readonly [number, number, number];

export interface LightVoice {
  /** Null where nothing is heard of the voice. */
  heights: VoiceHeights | null;
  colour: Rgb;
}

export interface LightScene {
  /** The size in CSS pixels, and the device pixels each takes. */
  width: number;
  height: number;
  ratio: number;
  dark: boolean;
  /** Seconds that drive the ripple. */
  time: number;
  /** Where less movement is asked for: one fixed shape, whatever is heard. */
  still: boolean;
  person: LightVoice;
  agent: LightVoice;
}

// The glow is drawn this many times smaller and laid over enlarged.
const GLOW_SHRINK = 4;
// The glow keeps its full width from this height up, and narrows with a lower stage.
const GLOW_HEIGHT = 270;
const BASE = 0.56;
const RISE = 0.47;
const FADED_END = 0.05;
const WHITE: Rgb = [255, 255, 255];
const DEEP: Rgb = [0, 70, 60];
const SILENT: readonly number[] = new Array<number>(SPECTRUM_POINTS).fill(0);

interface Curve {
  points: Float32Array;
  colour: Rgb;
  strength: number;
  reflected: boolean;
}

const paintOf = (colour: Rgb, alpha: number): string => `rgba(${colour.map(Math.round).join()},${alpha})`;

function mix([red, green, blue]: Rgb, other: Rgb, share: number): Rgb {
  return [red + (other[0] - red) * share, green + (other[1] - green) * share, blue + (other[2] - blue) * share];
}

const stillHeights = (phase: number): number[] =>
  Array.from({ length: SPECTRUM_POINTS }, (_, at) => {
    const across = at / (SPECTRUM_POINTS - 1);

    return 0.15 * (1 - across) * (1 + Math.sin(14 * across + phase));
  });

// The places of a curve, x and y in turn. It ripples a little even in silence, and the reflection sways sideways.
function pointsOf(heights: readonly number[], { width, height, time }: LightScene, reflected: boolean, phase: number): Float32Array {
  const points = new Float32Array(SPECTRUM_POINTS * 2);
  const last = SPECTRUM_POINTS - 1;

  for (let at = 0; at <= last; at++) {
    const across = at / last;
    const edge = Math.min(1, Math.sin(across * Math.PI) * 3.2) ** 0.8;
    let level: number;
    let reach = 1;

    if (reflected) {
      const swayed = across + 0.009 * Math.sin(across * 17 + time * 2.3 + phase) + 0.004 * Math.sin(across * 41 - time * 3.1);
      const from = Math.min(1, Math.max(0, swayed)) * last;
      const below = Math.min(last - 1, Math.floor(from));

      level = heights[below]! + (heights[below + 1]! - heights[below]!) * (from - below);
      reach = 0.58 + 0.1 * Math.sin(across * 13 - time * 1.9 + phase);
    } else {
      level = (heights[Math.max(0, at - 1)]! + 2 * heights[at]! + heights[Math.min(last, at + 1)]!) / 4;
    }

    const ripple = (Math.sin(across * 9 + time * 1.3 + phase) + Math.sin(across * 23 - time * 0.9 + phase)) * (reflected ? 1.9 : 1.5) * edge;
    const away = level * edge * height * RISE * reach + 2 + ripple;

    points[at * 2] = across * width;
    points[at * 2 + 1] = height * BASE + (reflected ? away : -away);
  }

  return points;
}

// A smooth path through every `stride`th point.
function pathOf(points: Float32Array, stride = 1): Path2D {
  const path = new Path2D();

  path.moveTo(points[0]!, points[1]!);
  for (let at = stride; at < SPECTRUM_POINTS - stride; at += stride) {
    const x = points[at * 2]!;
    const y = points[at * 2 + 1]!;

    path.quadraticCurveTo(x, y, (x + points[(at + stride) * 2]!) / 2, (y + points[(at + stride) * 2 + 1]!) / 2);
  }
  path.lineTo(points.at(-2)!, points.at(-1)!);

  return path;
}

// A voice's curve and its reflection, stronger the louder the voice is.
function curvesOf({ heights, colour }: LightVoice, scene: LightScene, phase: number): Curve[] {
  const still = scene.still ? stillHeights(phase) : null;
  const heard = still ?? heights?.heard ?? SILENT;
  const late = still ?? heights?.late ?? SILENT;
  // By the loudest pitch: a voice leaves most of the heights low, so their mean stays dim while it speaks.
  const strength = 0.38 + 0.62 * Math.min(1, Math.max(...heard) * 1.6);

  return [false, true].map((reflected) => ({ points: pointsOf(reflected ? late : heard, scene, reflected, phase), colour, strength, reflected }));
}

function paintFill(main: CanvasRenderingContext2D, { width, height }: LightScene, { points, colour, strength, reflected }: Curve): void {
  const base = height * BASE;
  const far = base + height * RISE * (reflected ? 0.62 : -1);
  const fade = main.createLinearGradient(0, base, 0, far);
  const area = pathOf(points);

  fade.addColorStop(0, paintOf(colour, 0.03 * strength));
  fade.addColorStop(1, paintOf(colour, 0.4 * strength * (reflected ? 0.5 : 1)));
  area.lineTo(width, base);
  area.lineTo(0, base);
  area.closePath();
  main.fillStyle = fade;
  main.fill(area);
}

// A line is stroked off the canvas so that only its shadow lands on it: a soft light for the price of one stroke.
function paintGlow(glow: CanvasRenderingContext2D, { height, dark }: LightScene, { points, colour, strength, reflected }: Curve): void {
  const spread = (reflected ? 34 : 26) * Math.min(1, height / GLOW_HEIGHT);
  const away = 2 * glow.canvas.width;

  glow.save();
  glow.lineCap = glow.lineJoin = "round";
  // A shadow's blur and offset are in the canvas's own pixels, whatever its transform.
  glow.shadowBlur = (spread * 0.5) / GLOW_SHRINK;
  glow.shadowColor = paintOf(colour, (reflected ? 0.2 : 0.3) * strength * (dark ? 1 : 0.85));
  glow.shadowOffsetX = away;
  glow.strokeStyle = "#000";
  glow.lineWidth = spread * 0.35;
  glow.translate(-away * GLOW_SHRINK, 0);
  glow.stroke(pathOf(points, 2));
  glow.restore();
}

function paintLine(main: CanvasRenderingContext2D, { dark }: LightScene, { points, colour, strength, reflected }: Curve): void {
  const path = pathOf(points);
  // A pale page washes a quiet line out, so it keeps more of its strength there.
  const alpha = dark ? strength : Math.max(0.6, strength) * 0.85;
  const strokes: [width: number, share: number][] = reflected ? [[4, 0.12], [2.4, 0.2]] : [[1.7, 0.9]];

  main.lineCap = main.lineJoin = "round";
  for (const [width, share] of strokes) {
    main.strokeStyle = paintOf(dark ? mix(colour, WHITE, 0.4) : colour, share * alpha);
    main.lineWidth = width;
    main.stroke(path);
  }
}

// Setting a canvas's size clears it and costs, so only a new size is set.
function sized(canvas: HTMLCanvasElement, width: number, height: number): void {
  if (canvas.width === width && canvas.height === height) return;

  canvas.width = width;
  canvas.height = height;
}

/** Draws both lights, the agent's over the person's; `glow` is a canvas of its own that is never shown. */
export function drawLight(main: CanvasRenderingContext2D, glow: CanvasRenderingContext2D, scene: LightScene): void {
  const { width, height, ratio, dark } = scene;

  if (width === 0 || height === 0) return;

  sized(main.canvas, Math.round(width * ratio), Math.round(height * ratio));
  sized(glow.canvas, Math.ceil(width / GLOW_SHRINK), Math.ceil(height / GLOW_SHRINK));

  main.setTransform(ratio, 0, 0, ratio, 0, 0);
  main.globalCompositeOperation = "source-over";
  main.clearRect(0, 0, width, height);
  glow.setTransform(1, 0, 0, 1, 0, 0);
  glow.clearRect(0, 0, glow.canvas.width, glow.canvas.height);
  glow.setTransform(1 / GLOW_SHRINK, 0, 0, 1 / GLOW_SHRINK, 0, 0);
  main.globalCompositeOperation = glow.globalCompositeOperation = dark ? "lighter" : "source-over";

  const agent = dark ? scene.agent : { ...scene.agent, colour: mix(scene.agent.colour, DEEP, 0.35) };
  const curves = [...curvesOf(scene.person, scene, 2.4), ...curvesOf(agent, scene, 0)];

  for (const curve of curves) {
    paintFill(main, scene, curve);
    paintGlow(glow, scene, curve);
  }
  main.imageSmoothingEnabled = true;
  main.imageSmoothingQuality = "high";
  main.drawImage(glow.canvas, 0, 0, glow.canvas.width * GLOW_SHRINK, glow.canvas.height * GLOW_SHRINK);
  for (const curve of curves) paintLine(main, scene, curve);

  const ends = main.createLinearGradient(0, 0, width, 0);

  ends.addColorStop(0, "#0000");
  ends.addColorStop(FADED_END, "#000");
  ends.addColorStop(1 - FADED_END, "#000");
  ends.addColorStop(1, "#0000");
  main.globalCompositeOperation = "destination-in";
  main.fillStyle = ends;
  main.fillRect(0, 0, width, height);
}
