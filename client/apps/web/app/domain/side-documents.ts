import { computed, shallowRef } from "vue";

// The document each place opened in the side panel, a place being a login at a console path, kept in this browser
// (docs/web.md, 「The side panel」). Nothing stands until `standAt` names a place, which only a browser does.
const SIDE_DOCUMENTS_KEY = "bmo-web.side-documents";
const PLACES_KEPT = 100;

export interface SideDocument {
  href: string;
  title: string;
}

/** How the side panel stood: folded beside the page or not, and its drawer open or not. */
export interface PanelLook {
  folded: boolean;
  drawer: boolean;
}

/** The side panel of the layout standing now: `read` says how it stands and whether the reader can see it,
 * `putBack` folds it or closes its drawer where `look` had it so, and never opens it. */
export interface SidePanelHandle {
  read: () => PanelLook & { seen: boolean };
  putBack: (look: PanelLook) => void;
}

// How the panel stood before a document was shown; `blank` is whether the empty artifacts tab was shown.
interface DocumentBefore extends PanelLook {
  blank: boolean;
}

interface PlaceRecord extends SideDocument {
  shown: boolean;
  before?: DocumentBefore;
}

// The places that hold a document, the latest written first.
type Places = [place: string, record: PlaceRecord][];

const standing = shallowRef<string | null>(null);
const places = shallowRef<Places>([]);
// Whether the reader chose the empty artifacts tab since coming to this place.
const blankChosen = shallowRef(false);
// Whether the reader's own press has shown a document since this place was come to or read back.
const asked = shallowRef(false);
let panel: SidePanelHandle | null = null;
// Set while the browser refuses a write: the list it holds is then older than the one in memory.
let unsaved = false;

const record = computed(() => places.value.find(([place]) => place === standing.value)?.[1] ?? null);

export const sideDocument = computed<SideDocument | null>(() => (record.value === null ? null : { href: record.value.href, title: record.value.title }));

export const documentShown = computed(() => record.value?.shown === true);

export const documentAsked = computed(() => asked.value);

export const documentPlace = computed(() => standing.value);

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
  asked.value = false;
}

/** Says the reader's own press brought the panel, and the document it shows, into view. */
export function askForDocument(): void {
  asked.value = true;
}

/** Holds the standing layout's panel, and answers the release. */
export function holdSidePanel(handle: SidePanelHandle): () => void {
  panel = handle;

  return () => {
    if (panel === handle) panel = null;
  };
}

function ownAddress(href: string): boolean {
  try {
    return new URL(href, window.location.origin).origin === window.location.origin;
  } catch {
    return false;
  }
}

function readBefore(held: unknown): DocumentBefore | undefined {
  if (held === null || typeof held !== "object") return undefined;

  const { folded, drawer, blank } = held as Record<string, unknown>;

  return typeof folded === "boolean" && typeof drawer === "boolean" && typeof blank === "boolean" ? { folded, drawer, blank } : undefined;
}

function readEntry(entry: unknown): Places {
  if (!Array.isArray(entry)) return [];

  const [place, held] = entry as unknown[];

  if (typeof place !== "string" || held === null || typeof held !== "object") return [];

  const { href, title, shown, before } = held as Record<string, unknown>;

  if (typeof href !== "string" || typeof title !== "string" || typeof shown !== "boolean" || !ownAddress(href)) return [];

  return [[place, { href, title, shown, before: readBefore(before) }]];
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

// A document taking the place of one the reader is looking at keeps what stood before the first.
function lookBefore(): DocumentBefore | undefined {
  const look = panel?.read();

  if (look === undefined) return undefined;
  if (documentShown.value && look.seen) return record.value?.before;

  return { folded: look.folded, drawer: look.drawer, blank: blankChosen.value };
}

export function openSideDocument(href: string, title: string): void {
  if (standing.value === null) return;

  put(standing.value, { href, title, shown: true, before: lookBefore() });
  blankChosen.value = false;
  askForDocument();
}

/** Stands this place on its document, or off the artifacts tab. */
export function showSideDocument(on: boolean): void {
  if (!on) blankChosen.value = false;
  else if (record.value !== null) askForDocument();

  if (standing.value === null || record.value === null || record.value.shown === on) return;

  put(standing.value, { ...record.value, shown: on });
}

/** Closes the place's document and puts the panel back as it stood before the document was shown. */
export function closeSideDocument(): void {
  if (standing.value === null) return;

  const before = record.value?.before;

  put(standing.value, null);

  if (before === undefined) return;
  if (before.blank) standEmpty();

  panel?.putBack(before);
}

export function standEmpty(): void {
  if (standing.value !== null) blankChosen.value = true;
}

/** Reads the kept documents back, once the page the server drew has mounted. */
export function restoreSideDocuments(): void {
  const stored = unsaved ? null : readStored();

  if (stored !== null) places.value = stored;

  asked.value = false;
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
