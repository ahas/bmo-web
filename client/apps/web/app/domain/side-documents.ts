import { computed, shallowRef } from "vue";

// The document each place opened in the side panel, a place being a login at a console path, kept in this browser
// (docs/web.md, 「The side panel」). Nothing stands until `standAt` names a place, which only a browser does.
const SIDE_DOCUMENTS_KEY = "bmo-web.side-documents";
const PLACES_KEPT = 100;

export interface SideDocument {
  href: string;
  title: string;
}

interface PlaceRecord extends SideDocument {
  shown: boolean;
}

// The places that hold a document, the latest written first.
type Places = [place: string, record: PlaceRecord][];

const standing = shallowRef<string | null>(null);
const places = shallowRef<Places>([]);
// Whether the reader chose the empty artifacts tab since coming to this place.
const blankChosen = shallowRef(false);
// Set while the browser refuses a write: the list it holds is then older than the one in memory.
let unsaved = false;

const record = computed(() => places.value.find(([place]) => place === standing.value)?.[1] ?? null);

export const sideDocument = computed<SideDocument | null>(() => (record.value === null ? null : { href: record.value.href, title: record.value.title }));

export const documentShown = computed(() => record.value?.shown === true);

/** Whether the artifacts tab is the one this place stands on. */
export const artifactsStand = computed(() => documentShown.value || blankChosen.value);

// The end of a place's value, the part that names its path.
function pathTail(path: string): string {
  return `,${JSON.stringify(path)}]`;
}

export function sidePlace(login: string | null, path: string): string {
  return `[${JSON.stringify(login)}${pathTail(path.replace(/(?<=.)\/+$/, ""))}`;
}

export function standAt(place: string): void {
  if (place === standing.value) return;

  standing.value = place;
  blankChosen.value = false;
}

function ownAddress(href: string): boolean {
  try {
    return new URL(href, window.location.origin).origin === window.location.origin;
  } catch {
    return false;
  }
}

function readEntry(entry: unknown): Places {
  if (!Array.isArray(entry)) return [];

  const [place, held] = entry as unknown[];

  if (typeof place !== "string" || held === null || typeof held !== "object") return [];

  const { href, title, shown } = held as Record<string, unknown>;

  if (typeof href !== "string" || typeof title !== "string" || typeof shown !== "boolean" || !ownAddress(href)) return [];

  return [[place, { href, title, shown }]];
}

// The list the browser holds, null where it refuses to be read.
function readStored(): Places | null {
  let raw: string | null;

  try {
    raw = window.localStorage.getItem(SIDE_DOCUMENTS_KEY);
  } catch {
    return null;
  }

  try {
    const held: unknown = JSON.parse(raw ?? "[]");

    return Array.isArray(held) ? held.flatMap(readEntry) : [];
  } catch {
    return [];
  }
}

// Changes the list as the browser holds it now, so the places another tab of the browser wrote stay.
function change(next: (held: Places) => Places): void {
  places.value = next((unsaved ? null : readStored()) ?? places.value).slice(0, PLACES_KEPT);

  try {
    window.localStorage.setItem(SIDE_DOCUMENTS_KEY, JSON.stringify(places.value));
    unsaved = false;
  } catch {
    unsaved = true;
  }
}

function put(place: string, next: PlaceRecord | null): void {
  change((held) => {
    const others = held.filter(([other]) => other !== place);

    return next === null ? others : [[place, next], ...others];
  });
}

export function openSideDocument(href: string, title: string): void {
  if (standing.value === null) return;

  put(standing.value, { href, title, shown: true });
  blankChosen.value = false;
}

/** Stands this place on its document, or off the artifacts tab. */
export function showSideDocument(on: boolean): void {
  if (!on) blankChosen.value = false;

  if (standing.value === null || record.value === null || record.value.shown === on) return;

  put(standing.value, { ...record.value, shown: on });
}

export function dropSideDocument(): void {
  if (standing.value !== null) put(standing.value, null);
}

export function standEmpty(): void {
  if (standing.value !== null) blankChosen.value = true;
}

/** Reads the kept documents back, once the page the server drew has mounted. */
export function restoreSideDocuments(): void {
  const stored = unsaved ? null : readStored();

  if (stored !== null) places.value = stored;
}

/** Carries what every login holds at one path to another, where a document already there stays. */
export function moveSideDocument(from: string, to: string): void {
  const moved = (place: string): string => (place.endsWith(pathTail(from)) ? `${place.slice(0, -pathTail(from).length)}${pathTail(to)}` : place);

  change((held) => {
    const taken = new Set(held.map(([place]) => place));

    return held.flatMap(([place, kept]): Places => {
      const there = moved(place);

      if (there === place) return [[place, kept]];

      return taken.has(there) ? [] : [[there, kept]];
    });
  });

  if (standing.value !== null) standing.value = moved(standing.value);
}
