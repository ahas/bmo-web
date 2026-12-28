import { describe, expect, test } from "bun:test";

import { carriedChange, changedPins, joinedChange, pinnedRuns, PINNED_ROOMS_MOST, readPinnedRooms, roomOfAddress, roomRuns } from "../../apps/web/shared/pinned-rooms";

import type { DrawnGroup, PinChange, RoomPlace } from "../../apps/web/shared/pinned-rooms";
import type { SidebarChange } from "../../apps/web/shared/sidebar-layout";

// The room list cut into the rooms a reader pinned and the rest, and what a row carried within that one list means
// (docs/web.md, 「Sidebar」).

describe("a reader's own pinned rooms", () => {
  test("stand first in the reader's order, a number the list no longer holds passed over", () => {
    expect(pinnedRuns([11, 12, 13, 14], [14, 99, 12])).toEqual({ pinned: [14, 12], rest: [11, 13] });
    expect(pinnedRuns([11, 12], [])).toEqual({ pinned: [], rest: [11, 12] });
  });

  test("are read as whole room numbers, each once where it was first named, however many stand", () => {
    expect(readPinnedRooms([21, -22, 21, "23", 2.5, null])).toEqual([21, -22]);
    expect(readPinnedRooms({ 21: true })).toEqual([]);
    expect(readPinnedRooms(Array.from({ length: PINNED_ROOMS_MOST + 1 }, (_, at) => at))).toHaveLength(PINNED_ROOMS_MOST + 1);
  });

  test("are told from the other sidebar entries by the room's own address", () => {
    expect(roomOfAddress("/rooms/31")).toBe(31);
    expect(roomOfAddress("/rooms/-31")).toBe(-31);
    expect(roomOfAddress("/rooms/31/info")).toBeNull();
    expect(roomOfAddress(undefined)).toBeNull();
  });
});

describe("one change of the pinned rooms", () => {
  // The room list holds 11 and 12 alone; 90 and 91 are pinned rooms the reader's list does not show.
  const list = [90, 11, 91, 12];
  const cases: [string, PinChange, number[]][] = [
    ["pins a room at the end where no place is named", { room: 13, pinned: true }, [90, 11, 91, 12, 13]],
    ["leaves a room already pinned where it stands when no place is named", { room: 11, pinned: true }, [90, 11, 91, 12]],
    ["puts a room at the end", { room: 11, pinned: true, before: null }, [90, 91, 12, 11]],
    ["puts a new room in front of the one named", { room: 13, pinned: true, before: 12 }, [90, 11, 91, 13, 12]],
    ["moves a pinned room in front of the one named", { room: 12, pinned: true, before: 11 }, [90, 12, 11, 91]],
    ["puts a room at the end where the one named is not pinned", { room: 11, pinned: true, before: 77 }, [90, 91, 12, 11]],
    ["leaves a pinned room named in front of itself where it stands", { room: 11, pinned: true, before: 11 }, [90, 11, 91, 12]],
    ["lets a room go", { room: 11, pinned: false }, [90, 91, 12]],
    ["lets go of nothing where the room is not pinned", { room: 13, pinned: false }, [90, 11, 91, 12]]
  ];

  test.each(cases)("%s, every other room kept in its order", (_, change, order) => {
    expect(changedPins(list, change)).toEqual(order);
  });

  test("is none where a new room passes the ceiling, a full list still moving and letting go", () => {
    const full = Array.from({ length: PINNED_ROOMS_MOST }, (_, at) => at);

    expect(changedPins(full.slice(1), { room: 900, pinned: true })).toHaveLength(PINNED_ROOMS_MOST);
    expect(changedPins(full, { room: 900, pinned: true })).toBeNull();
    expect(changedPins(full, { room: 5, pinned: true, before: 0 })?.slice(0, 2)).toEqual([5, 0]);
    expect(changedPins(full, { room: 5, pinned: false })).toHaveLength(PINNED_ROOMS_MOST - 1);
  });
});

function placesOf(pinned: number[], rest: number[], groups: DrawnGroup[] = []): RoomPlace[] {
  return roomRuns(pinned, rest, { collapsed: false, reading: false }, groups).flatMap((row) => (row.kind === "head" ? [] : [row]));
}

describe("the change a carry makes", () => {
  const cases: [string, number[], number[], number, number, PinChange | null][] = [
    ["from the rest into the pinned is in front of the row it lands above", [11, 12], [13, 14], 3, 1, { room: 14, pinned: true, before: 12 }],
    ["down within the pinned is in front of the next row", [11, 12, 13], [14], 0, 1, { room: 11, pinned: true, before: 13 }],
    ["up within the pinned is in front of the row it lands above", [11, 12, 13], [14], 2, 0, { room: 13, pinned: true, before: 11 }],
    ["to the last of the pinned is at the end", [11, 12, 13], [14], 0, 2, { room: 11, pinned: true, before: null }],
    ["onto the empty pinned run is the first pin", [], [13, 14], 2, 0, { room: 14, pinned: true, before: null }],
    ["out of the pinned lets the room go", [11, 12], [13], 0, 2, { room: 11, pinned: false }],
    ["onto the empty rest lets the room go", [11, 12], [], 0, 2, { room: 11, pinned: false }],
    ["within the rest is none", [11], [13, 14], 1, 2, null],
    ["to its own place is none", [11, 12], [13], 1, 1, null],
    ["to a place outside the list is none", [11], [13], 0, 2, null],
    ["from a place outside the list is none", [11], [13], 2, 0, null],
    ["from the line that says a run is empty is none", [], [13, 14], 0, 1, null]
  ];

  test.each(cases)("%s", (_, pinned, rest, from, to, pin) => {
    expect(carriedChange(placesOf(pinned, rest), from, to)).toEqual(pin === null ? null : { pin });
  });
});

describe("the rows of the list", () => {
  const described = (places: RoomPlace[]) => places.map((row) => (row.kind === "room" ? row.room : row.kind === "group" ? row.group : `${row.run}-none`));
  const groups: DrawnGroup[] = [
    { id: "work", rooms: [11, 13, 14], open: true },
    { id: "shut", rooms: [15], open: false },
    { id: "empty", rooms: [], open: true }
  ];

  test("stand the pinned run, each group with the rooms of it that are not pinned in the list's order, then the rest", () => {
    const places = placesOf([14], [13, 12, 11, 15], groups);

    expect(described(places)).toEqual([14, "work", 13, 11, "shut", "empty", 12]);
    expect(places.map((row) => row.place)).toEqual(places.map((_, at) => at));
  });

  test("say the rest is empty where every unpinned room is in a group", () => {
    expect(described(placesOf([], [15], groups))).toEqual(["pinned-none", "work", "shut", "empty", "rest-none"]);
  });

  test("say nothing of pins while the reader's order is still being read", () => {
    expect(roomRuns([], [13], { collapsed: false, reading: true })).toEqual([{ kind: "room", room: 13, place: 0, pinned: false, group: null, parts: false, closes: false }]);
  });
});

describe("rooms carried among groups", () => {
  const groups: DrawnGroup[] = [
    { id: "one", rooms: [11, 21, 22], open: true },
    { id: "two", rooms: [31], open: false }
  ];
  // 0: 11 pinned, 1: head one, 2: 21, 3: 22, 4: head two, 5: 41, 6: 42
  const places = placesOf([11], [21, 22, 31, 41, 42], groups);
  const carried = (from: number, to: number) => carriedChange(places, from, to);
  const grouped = (room: number, group: string | null): SidebarChange => ({ kind: "group-room", room, group });

  test("go into the group of the row they take the place of, and leave it among the rooms in none", () => {
    expect(carried(5, 2)).toEqual({ layout: grouped(41, "one") });
    expect(carried(2, 4)).toEqual({ layout: grouped(21, "two") });
    expect(carried(5, 4)).toEqual({ layout: grouped(41, "one") });
    expect(carried(2, 5)).toEqual({ layout: grouped(21, null) });
  });

  test("moved up onto the line over the rooms in none, join the group above it", () => {
    const loose: RoomPlace = { kind: "none", run: "rest", place: 0, parts: false, closes: false };
    // The settings' list: 0: head one, 1: 21, 2: the line, 3: 41
    const listed: RoomPlace[] = placesOf([], [21, 41], [groups[0]!]).filter((place) => place.kind !== "none");

    listed.splice(2, 0, loose);

    expect(carriedChange(listed, 3, 2)).toEqual({ layout: grouped(41, "one") });
    expect(carriedChange([loose, listed[3]!], 1, 0)).toBeNull();
  });

  test("change nothing within one group or among the rooms in none", () => {
    expect(carried(2, 3)).toBeNull();
    expect(carried(5, 6)).toBeNull();
  });

  test("keep their group as they are pinned, and are let go as they leave the pinned run", () => {
    // Above the first group's head is the end of the pinned run.
    expect(carried(3, 1)).toEqual({ pin: { room: 22, pinned: true, before: null } });
    expect(carried(2, 0)).toEqual({ pin: { room: 21, pinned: true, before: 11 } });
    expect(carried(0, 2)).toEqual({ pin: { room: 11, pinned: false } });
    expect(carried(0, 4)).toEqual({ layout: grouped(11, "two"), pin: { room: 11, pinned: false } });
    expect(carried(0, 6)).toEqual({ layout: grouped(11, null), pin: { room: 11, pinned: false } });
  });

  test("leave their group on the last place where every unpinned room is in one", () => {
    // 0: 11 pinned, 1: head one, 2: 21, 3: 22, 4: head two, 5: the landing place
    const allGrouped = placesOf([11], [21, 22, 31], groups);

    expect(carriedChange(allGrouped, 2, 5)).toEqual({ layout: grouped(21, null) });
    expect(carriedChange(allGrouped, 0, 5)).toEqual({ layout: grouped(11, null), pin: { room: 11, pinned: false } });
  });

  test("a group's head moves the group before the head it lands above", () => {
    expect(carried(4, 1)).toEqual({ layout: { kind: "reorder", list: "roomGroups", id: "two", before: "one" } });
    expect(carried(1, 6)).toEqual({ layout: { kind: "reorder", list: "roomGroups", id: "one", before: null } });
    expect(carried(1, 3)).toBeNull();
  });

  test("let go on a room in no group make a group of the two, and on a group or its room join it", () => {
    const joined = (from: number, onto: number) => joinedChange(places, from, onto, () => "made");

    expect(joined(5, 6)).toEqual({ layout: { kind: "add-group", id: "made", name: null, colour: "sky", rooms: [42, 41] } });
    expect(joined(2, 6)).toEqual({ layout: { kind: "add-group", id: "made", name: null, colour: "sky", rooms: [42, 21] } });
    expect(joined(5, 4)).toEqual({ layout: grouped(41, "two") });
    expect(joined(5, 3)).toEqual({ layout: grouped(41, "one") });
    expect(joined(0, 1)).toEqual({ pin: { room: 11, pinned: false } });
    expect(joined(0, 6)).toEqual({ layout: { kind: "add-group", id: "made", name: null, colour: "sky", rooms: [42, 11] }, pin: { room: 11, pinned: false } });
    expect(joined(2, 1)).toBeNull();
    expect(joined(2, 3)).toBeNull();
    expect(joined(5, 0)).toBeNull();
    expect(joined(1, 6)).toBeNull();
  });
});
