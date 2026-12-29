import { BUNDLE_AREA } from "./bundle-loader";

// Whether the page standing is held against being drawn anew: it stays across the move and something on it would be
// lost, a live talk, typed words not yet gone, or a bundle's video or audio.

/** A field the person typed into, as far as it is judged: an input, a textarea or an editable element. */
export interface TypedField {
  isConnected: boolean;
  isContentEditable: boolean;
  textContent: string | null;
  type?: string;
  value?: string;
}

/** A route moved between, as far as it is judged. */
export interface MovedRoute {
  path: string;
  meta: { key?: unknown };
}

/** What the page holds as it is judged. */
export interface PageHolds {
  talking: boolean;
  fields: Iterable<TypedField>;
  media: boolean;
}

// The inputs whose value is no words the person wrote, and the search box, whose words are only asked with.
const NOT_WORDS = new Set(["search", "checkbox", "radio", "range", "color"]);

const typed = new Set<HTMLElement>();

function forgetGone(): void {
  for (const field of typed) {
    if (!field.isConnected) typed.delete(field);
  }
}

function remember(event: Event): void {
  const field = event.composedPath()[0];

  if (!(field instanceof HTMLElement) || !(field.isContentEditable || field.matches("input, textarea"))) return;

  forgetGone();
  typed.add(field);
}

/** Remembers each field typed into under a document. */
export function watchTyping(under: Pick<Document, "addEventListener">): void {
  under.addEventListener("input", remember, true);
}

if (typeof document !== "undefined") watchTyping(document);

function keyOf(route: MovedRoute): string | undefined {
  const { key } = route.meta;
  const made: unknown = typeof key === "function" ? key(route) : key;

  return typeof made === "string" ? made : undefined;
}

/** Whether the screen standing stays across a move: both routes carry one page key. */
export function screenStays(to: MovedRoute, from: MovedRoute): boolean {
  const key = keyOf(to);

  return key !== undefined && key === keyOf(from);
}

function holdsWords(field: TypedField): boolean {
  if (!field.isConnected || NOT_WORDS.has(field.type ?? "")) return false;

  const words = field.isContentEditable ? field.textContent : field.value;

  return (words ?? "").trim() !== "";
}

/** Whether the page is held on a move from one route to another. */
export function pageHeld(to: MovedRoute, from: MovedRoute, { talking, fields, media }: PageHolds): boolean {
  return screenStays(to, from) && (talking || media || [...fields].some(holdsWords));
}

/** What the page holds now, `talking` being whether a live talk is on. */
export function pageHolds(talking: boolean): PageHolds {
  forgetGone();

  return { talking, fields: typed, media: document.querySelector(`[${BUNDLE_AREA}] :is(video, audio)`) !== null };
}
