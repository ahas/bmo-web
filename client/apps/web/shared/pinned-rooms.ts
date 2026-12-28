// Which rooms the reader stands above the rest of the sidebar's room list, and in what order
// (docs/web.md, 「Sidebar」). The order is the reader's own and the console keeps it, a room number
// to a place, so a room renamed keeps its place and a number the room list no longer holds is
// passed over. It is a different thing from the pinned order the receiver keeps for the whole
// deployment, which the room screen's own pin writes and which no reader orders for themselves.
// Under the pinned rooms stand the groups the reader made of rooms, then the rooms in none.

import type { SidebarChange } from "./sidebar-layout";

// How many rooms one reader may stand above the rest, the ones the room list does not hold among them. A
// sidebar holds a few; the ceiling is here so a written order cannot grow without bound.
export const PINNED_ROOMS_MOST = 200;

/** The room numbers of a written order, in the order they were given, each a whole number and named once. */
export function readPinnedRooms(value: unknown): number[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return [...new Set(value.filter((one): one is number => Number.isSafeInteger(one)))];
}

/**
 * One change of a reader's pinned rooms: a room let go, or a room pinned. `before` is the room it is put in front
 * of, null for the end; with none named, a room already pinned keeps its place and any other goes to the end.
 */
export type PinChange = { room: number; pinned: false } | { room: number; pinned: true; before?: number | null };

/**
 * The pinned rooms with one change made and every other room left as it was, whether or not the reader's room list
 * holds it, or null where a room newly pinned would pass the ceiling. A `before` that is not pinned stands for the end.
 */
export function changedPins(list: readonly number[], change: PinChange): number[] | null {
  const { room } = change;
  const held = list.includes(room);
  const others = list.filter((one) => one !== room);

  if (!change.pinned) return others;
  if (!held && list.length >= PINNED_ROOMS_MOST) return null;
  if (held && (change.before === undefined || change.before === room)) return [...list];

  const at = others.findIndex((one) => one === change.before);

  return at === -1 ? [...others, room] : others.toSpliced(at, 0, room);
}

/** The room a sidebar entry's address names, or null where the address names no room. */
export function roomOfAddress(address: unknown): number | null {
  if (typeof address !== "string") {
    return null;
  }

  // A room's number is signed: the deployment's own rooms stand under negative numbers.
  const found = /^\/rooms\/(-?\d+)$/.exec(address);

  return found === null ? null : Number(found[1]);
}

/**
 * The room list cut into its two runs: the rooms the reader pinned, in the reader's own order, and
 * every other room in the order it already stood in. A pinned number the list does not hold stands
 * for nothing, and no room stands in both runs.
 */
export function pinnedRuns(rooms: readonly number[], pinned: readonly number[]): { pinned: number[]; rest: number[] } {
  const held = new Set(rooms);
  const first = pinned.filter((room) => held.has(room));
  const standing = new Set(first);

  return { pinned: first, rest: rooms.filter((room) => !standing.has(room)) };
}

/** A group of rooms as the list draws it: the rooms the reader put in it and whether it stands open. */
export interface DrawnGroup {
  id: string;
  rooms: readonly number[];
  open: boolean;
}

/**
 * One row of the sidebar's room list: the pinned run's heading, a group's head, a room, or the line that says a run
 * holds no room. Every row but the heading holds its place among them, which a carry is told by. A room's `group` is
 * the one the reader put it in, which a pinned room keeps and does not stand in. `parts` is the row that draws the
 * hairline under the pinned run.
 */
export type RoomRun =
  | { kind: "head" }
  | { kind: "group"; group: string; place: number; parts: boolean; closes: boolean }
  | { kind: "none"; run: "pinned" | "rest"; place: number; parts: boolean; closes: boolean }
  | { kind: "room"; room: number; place: number; pinned: boolean; group: string | null; parts: boolean; closes: boolean };

/** A row of the list that holds a place. */
export type RoomPlace = Exclude<RoomRun, { kind: "head" }>;

/**
 * The rows of the room list, in the order they stand (docs/web.md, 「Sidebar」): the pinned run, each group's head with
 * its rooms under it where it stands open, and the rooms in no group. A group's rooms are those of it the reader has
 * not pinned, in the order the room list stands them in. Folded to pictures, an open group stands its rooms alone.
 *
 * The heading stands whenever the sidebar is open, so the first pin has a place to land; folded there is no carry, so
 * it stands only where the reader has pinned something. Neither it nor a line that says a run is empty stands before
 * the reader's own order has answered, since an empty run shown first would say they pinned nothing and then take it
 * back.
 *
 * The line under the pinned run is drawn by the first row below it, and only where a row of that run stands above;
 * that row of the pinned run `closes` it, keeping the room above the line inside its own box.
 */
export function roomRuns(
  pinned: readonly number[],
  rest: readonly number[],
  state: { collapsed: boolean; reading: boolean },
  groups: readonly DrawnGroup[] = []
): RoomRun[] {
  const open = !state.collapsed && !state.reading;
  const rows: RoomRun[] = [];
  const at = () => rows.filter((row) => row.kind !== "head").length;
  const room = (one: number, isPinned: boolean, group: string | null) =>
    rows.push({ kind: "room", room: one, place: at(), pinned: isPinned, group, parts: false, closes: false });
  const none = (run: "pinned" | "rest") => rows.push({ kind: "none", run, place: at(), parts: false, closes: false });
  const groupOf = new Map(groups.flatMap((group) => group.rooms.map((one) => [one, group.id] as const)));

  if (!state.reading && (pinned.length > 0 || !state.collapsed)) rows.push({ kind: "head" });

  pinned.forEach((one) => room(one, true, groupOf.get(one) ?? null));

  if (open && pinned.length === 0) none("pinned");

  const below = rows.length;
  const parted = rows.some((row) => row.kind !== "head");

  for (const group of groups) {
    if (!state.collapsed || !group.open) rows.push({ kind: "group", group: group.id, place: at(), parts: false, closes: false });
    if (group.open) rest.filter((one) => groupOf.get(one) === group.id).forEach((one) => room(one, false, group.id));
  }

  const loose = rest.filter((one) => !groupOf.has(one));

  loose.forEach((one) => room(one, false, null));

  if (open && loose.length === 0) none("rest");

  const first = rows[below];
  const above = rows[below - 1];

  if (parted && first !== undefined && first.kind !== "head" && above !== undefined && above.kind !== "head") {
    first.parts = true;
    above.closes = true;
  }

  return rows;
}

/** What a row set down changes: the reader's arrangement, their pins, or both. */
export interface RoomCarry {
  layout?: SidebarChange;
  pin?: PinChange;
}

// The run a row stands in: the pinned one, a group's, or that of the rooms in none.
function runOf(place: RoomPlace): { pinned: boolean; group: string | null } {
  if (place.kind === "group") return { pinned: false, group: place.group };
  if (place.kind === "none") return { pinned: place.run === "pinned", group: null };

  return place.pinned ? { pinned: true, group: null } : { pinned: false, group: place.group };
}

// The group a head lands before: the next one under the place it stands at.
function groupUnder(places: readonly RoomPlace[], at: number): string | null {
  const next = places.slice(at + 1).find((place) => place.kind === "group");

  return next?.kind === "group" ? next.group : null;
}

/**
 * What a carried row changes where it is set down, or null where it changes nothing. It takes the run of the row whose
 * place it takes, save that a row moved up onto a group's head, or onto the line under the groups, lands above it, in the run over it. A row landing
 * in the pinned run is pinned in front of the row it lands above; one carried out of that run is let go, and leaves its
 * group too where it lands among the rooms in none. The rooms of a group or of none keep no order of the reader's own.
 * A group's head carried moves the group.
 */
export function carriedChange(places: readonly RoomPlace[], from: number, to: number): RoomCarry | null {
  const row = places[from];
  const onto = places[to];

  if (from === to || row === undefined || onto === undefined || row.kind === "none") return null;

  if (row.kind === "group") {
    const before = groupUnder(places.toSpliced(from, 1).toSpliced(to, 0, row), to);

    return before === groupUnder(places, from) ? null : { layout: { kind: "reorder", list: "roomGroups", id: row.group, before } };
  }

  const head = onto.kind === "group" || (onto.kind === "none" && onto.run === "rest");
  const target = runOf(head && from > to ? (places[to - 1] ?? onto) : onto);
  const { room } = row;

  if (target.pinned) {
    const others = places.flatMap((place) => (place.kind === "room" && place.pinned && place.room !== room ? [place.room] : []));

    return { pin: { room, pinned: true, before: others[to] ?? null } };
  }

  const carry: RoomCarry = {
    ...(row.group === target.group ? {} : { layout: { kind: "group-room", room, group: target.group } }),
    ...(row.pinned ? { pin: { room, pinned: false } } : {})
  };

  return carry.layout === undefined && carry.pin === undefined ? null : carry;
}

/**
 * What a room let go on another row changes, or null where that row takes none: on a group's head or a room of a group
 * it goes into that group, and on a room in none the two make a new group under the id `newId` gives.
 */
export function joinedChange(places: readonly RoomPlace[], from: number, onto: number, newId: () => string): RoomCarry | null {
  const row = places[from];
  const target = places[onto];

  if (from === onto || row?.kind !== "room" || target === undefined || target.kind === "none") return null;
  if (target.kind === "room" && target.pinned) return null;

  const { room } = row;
  const unpinned: RoomCarry = row.pinned ? { pin: { room, pinned: false } } : {};

  if (target.group === null) {
    return target.kind === "room" ? { layout: { kind: "add-group", id: newId(), name: null, colour: "sky", rooms: [target.room, room] }, ...unpinned } : null;
  }

  if (row.group !== target.group) return { layout: { kind: "group-room", room, group: target.group }, ...unpinned };

  return row.pinned ? unpinned : null;
}
