// Which rooms the reader stands above the rest of the sidebar's room list, and in what order
// (docs/web.md, 「Sidebar」). The order is the reader's own and the console keeps it, a room number
// to a place, so a room renamed keeps its place and a number the room list no longer holds is
// passed over. It is a different thing from the pinned order the receiver keeps for the whole
// deployment, which the room screen's own pin writes and which no reader orders for themselves.
// Under the pinned rooms stand the groups the reader made of rooms, then the rooms in none. The two are lists of
// their own, so a carry orders pinned rooms among themselves or moves the rows below them, never between the two.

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
 * One row of the list under the pinned rooms: a group's head, a room, or the wordless place that takes a room out of
 * its group. Every row holds its place among them, which a carry is told by.
 */
export type RoomPlace =
  | { kind: "group"; group: string; place: number }
  | { kind: "none"; place: number }
  | { kind: "room"; room: number; place: number; group: string | null };

/**
 * The rows under the pinned rooms, in the order they stand (docs/web.md, 「Sidebar」): each group's head with its rooms
 * under it where it stands open, and the rooms in no group. A group's rooms are those of it the reader has not pinned,
 * in the order the room list stands them in. Folded to pictures, an open group stands its rooms alone.
 *
 * The landing place stands only where groups leave no room outside them, the sidebar is open and the reader's own
 * order has answered, so there is something to carry and somewhere to take it out of.
 */
export function roomRuns(rest: readonly number[], state: { collapsed: boolean; reading: boolean }, groups: readonly DrawnGroup[] = []): RoomPlace[] {
  const rows: RoomPlace[] = [];
  const room = (one: number, group: string | null) => rows.push({ kind: "room", room: one, place: rows.length, group });
  const groupOf = new Map(groups.flatMap((group) => group.rooms.map((one) => [one, group.id] as const)));

  for (const group of groups) {
    if (!state.collapsed || !group.open) rows.push({ kind: "group", group: group.id, place: rows.length });
    if (group.open) rest.filter((one) => groupOf.get(one) === group.id).forEach((one) => room(one, group.id));
  }

  const loose = rest.filter((one) => !groupOf.has(one));

  loose.forEach((one) => room(one, null));

  if (!state.collapsed && !state.reading && groups.length > 0 && loose.length === 0) rows.push({ kind: "none", place: rows.length });

  return rows;
}

// The group a head lands before: the next one under the place it stands at.
function groupUnder(places: readonly RoomPlace[], at: number): string | null {
  const next = places.slice(at + 1).find((place) => place.kind === "group");

  return next?.kind === "group" ? next.group : null;
}

/**
 * What a carried row changes where it is set down, or null where it changes nothing. A room takes the group of the row
 * whose place it takes, save that one moved up onto a group's head, or onto the landing place, lands above it, in the
 * group over it. The rooms of a group or of none keep no order of the reader's own. A group's head carried moves the
 * group.
 */
export function carriedChange(places: readonly RoomPlace[], from: number, to: number): SidebarChange | null {
  const row = places[from];
  const onto = places[to];

  if (from === to || row === undefined || onto === undefined || row.kind === "none") return null;

  if (row.kind === "group") {
    const before = groupUnder(places.toSpliced(from, 1).toSpliced(to, 0, row), to);

    return before === groupUnder(places, from) ? null : { kind: "reorder", list: "roomGroups", id: row.group, before };
  }

  const target = onto.kind !== "room" && from > to ? (places[to - 1] ?? onto) : onto;
  const group = target.kind === "none" ? null : target.group;

  return row.group === group ? null : { kind: "group-room", room: row.room, group };
}

/** What a pinned room carried among the pinned changes, or null where it changes nothing. */
export function pinnedChange(pinned: readonly number[], from: number, to: number): PinChange | null {
  const room = pinned[from];

  if (from === to || room === undefined || pinned[to] === undefined) return null;

  return { room, pinned: true, before: pinned.toSpliced(from, 1)[to] ?? null };
}

/**
 * What a room let go on another row changes, or null where that row takes none: on a group's head or a room of a group
 * it goes into that group, and on a room in none the two make a new group under the id `newId` gives.
 */
export function joinedChange(places: readonly RoomPlace[], from: number, onto: number, newId: () => string): SidebarChange | null {
  const row = places[from];
  const target = places[onto];

  if (from === onto || row?.kind !== "room" || target === undefined || target.kind === "none") return null;
  if (target.kind === "room" && target.group === null) return { kind: "add-group", id: newId(), name: null, colour: "sky", rooms: [target.room, row.room] };

  return row.group === target.group ? null : { kind: "group-room", room: row.room, group: target.group };
}
