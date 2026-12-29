// Whether a picture that carries its own colours can be seen on the console's screens, light and dark.

export type Rgb = readonly [number, number, number];

const BACKGROUNDS: readonly Rgb[] = [
  [255, 255, 255],
  [24, 24, 27]
];
const BLACK: Rgb = [0, 0, 0];
const NAMED = new Map<string, Rgb>([["black", BLACK], ["white", [255, 255, 255]], ["currentcolor", BLACK]]);
const PAINTS = ["fill", "stroke", "stop-color"];
const SHAPES = new Set(["path", "rect", "circle", "ellipse", "polygon", "polyline", "text"]);
// What draws in colours no attribute tells: a raster, a stylesheet, a paint server.
const UNREAD = new Set(["image", "foreignObject", "style", "linearGradient", "radialGradient", "pattern"]);

function paintOf(element: Element, paint: string): string | null {
  const styled = (element as SVGElement).style?.getPropertyValue(paint);

  return (styled || element.getAttribute(paint))?.trim().toLowerCase() || null;
}

function rgbOf(value: string): Rgb | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(value)?.[1];

  if (hex === undefined) return NAMED.get(value) ?? null;

  const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex;

  const channel = (at: number): number => Number.parseInt(full.slice(at, at + 2), 16);

  return [channel(0), channel(2), channel(4)];
}

/** The colours an SVG paints in, black where it names none, or null where one of them cannot be read. It reads
 * with the browser's own parser, so it runs where a document does. */
export function svgColours(svg: string): Rgb[] | null {
  const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;

  if (root.localName !== "svg") return null;

  const found: Rgb[] = [];
  let unfilled = false;

  for (const element of [root, ...root.querySelectorAll("*")]) {
    // A mask's and a clip's colours shape other marks and are never seen.
    if (element.closest("mask, clipPath") !== null) continue;
    if (UNREAD.has(element.localName)) return null;

    for (const paint of PAINTS) {
      const value = paintOf(element, paint);

      if (value === null || value === "none" || value === "transparent" || value === "inherit") continue;

      const rgb = rgbOf(value);

      if (rgb === null) return null;
      found.push(rgb);
    }

    if (!SHAPES.has(element.localName)) continue;

    let filled: Element | null = element;

    while (filled !== null && paintOf(filled, "fill") === null) filled = filled.parentElement;
    unfilled ||= filled === null;
  }

  return unfilled || found.length === 0 ? [...found, BLACK] : found;
}

function linear(channel: number): number {
  const value = channel / 255;

  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance([r, g, b]: Rgb): number {
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(one: Rgb, other: Rgb): number {
  const [low, high] = [luminance(one), luminance(other)].sort((a, b) => a - b) as [number, number];

  return (high + 0.05) / (low + 0.05);
}

function chroma(rgb: Rgb): number {
  const [r, g, b] = rgb.map(linear) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  return Math.hypot(1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s);
}

// A colour of its own hue is seen at a lower contrast than a grey is.
function seen(colour: Rgb, background: Rgb): boolean {
  const ratio = contrast(colour, background);

  return ratio >= 3 || (chroma(colour) >= 0.1 && ratio >= 1.3);
}

/** Whether on one of the screens' backgrounds none of the colours is seen. */
export function isBuried(colours: readonly Rgb[]): boolean {
  return BACKGROUNDS.some((background) => !colours.some((colour) => seen(colour, background)));
}
