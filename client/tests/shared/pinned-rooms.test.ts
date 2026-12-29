import { describe, expect, test } from "bun:test";

import { carriedChange, changedPins, joinedChange, pinnedChange, pinnedRuns, PINNED_ROOMS_MOST, readPinnedRooms, roomOfAddress, roomRuns } from "../../apps/web/shared/pinned-rooms";

import type { DrawnGroup, PinChange, RoomPlace } from "../../apps/web/shared/pinned-rooms";
import type { SidebarChange } from "../../apps/web/shared/sidebar-layout";

// The room list cut into the rooms a reader pinned and the rest, and what a row carried within either of them means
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

const OPEN = { collapsed: false, reading: false };

describe("a pinned room carried", () => {
  const cases: [string, number, number, PinChange | null][] = [
    ["down is in front of the next row", 0, 1, { room: 11, pinned: true, before: 13 }],
    ["up is in front of the row it lands above", 2, 0, { room: 13, pinned: true, before: 11 }],
    ["to the last is at the end", 0, 2, { room: 11, pinned: true, before: null }],
    ["to its own place is none", 1, 1, null],
    ["past the pinned is none", 0, 3, null],
    ["from outside the pinned is none", 3, 0, null]
  ];

  test.each(cases)("%s", (_, from, to, change) => {
    expect(pinnedChange([11, 12, 13], from, to)).toEqual(change);
  });
});

describe("the rows under the pinned rooms", () => {
  const described = (places: RoomPlace[]) => places.map((row) => (row.kind === "room" ? row.room : row.kind === "group" ? row.group : "landing"));
  const groups: DrawnGroup[] = [
    { id: "work", rooms: [11, 13, 14], open: true },
    { id: "shut", rooms: [15], open: false },
    { id: "empty", rooms: [], open: true }
  ];

  test("stand each group with the rooms of it that are not pinned in the list's order, then the rest", () => {
    const places = roomRuns(pinnedRuns([13, 12, 11, 15, 14], [14]).rest, OPEN, groups);

    expect(described(places)).toEqual(["work", 13, 11, "shut", "empty", 12]);
    expect(places.map((row) => row.place)).toEqual(places.map((_, at) => at));
  });

  test("hold no row for a list every room of which is pinned or none is", () => {
    expect(roomRuns([], OPEN)).toEqual([]);
    expect(described(roomRuns([13], OPEN))).toEqual([13]);
  });

  test("end in the landing place only where every unpinned room is in a group", () => {
    expect(described(roomRuns([15], OPEN, groups))).toEqual(["work", "shut", "empty", "landing"]);
    expect(described(roomRuns([15], { collapsed: false, reading: true }, groups))).not.toContain("landing");
    expect(described(roomRuns([15], { collapsed: true, reading: false }, groups))).not.toContain("landing");
  });
});

describe("rooms carried among groups", () => {
  const groups: DrawnGroup[] = [
    { id: "one", rooms: [21, 22], open: true },
    { id: "two", rooms: [31], open: false }
  ];
  // 0: head one, 1: 21, 2: 22, 3: head two, 4: 41, 5: 42
  const places = roomRuns([21, 22, 31, 41, 42], OPEN, groups);
  const carried = (from: number, to: number) => carriedChange(places, from, to);
  const grouped = (room: number, group: string | null): SidebarChange => ({ kind: "group-room", room, group });

  test("go into the group of the row they take the place of, and leave it among the rooms in none", () => {
    expect(carried(4, 1)).toEqual(grouped(41, "one"));
    expect(carried(1, 3)).toEqual(grouped(21, "two"));
    expect(carried(4, 3)).toEqual(grouped(41, "one"));
    expect(carried(1, 4)).toEqual(grouped(21, null));
  });

  test("join the first group where moved up onto its head", () => {
    expect(carried(4, 0)).toEqual(grouped(41, "one"));
  });

  test("moved up onto the line over the rooms in none, join the group above it", () => {
    const loose: RoomPlace = { kind: "none", place: 0 };
    // The settings' list: 0: head one, 1: 21, 2: the line, 3: 41
    const listed = roomRuns([21, 41], OPEN, [groups[0]!]).toSpliced(2, 0, loose);

    expect(carriedChange(listed, 3, 2)).toEqual(grouped(41, "one"));
    expect(carriedChange([loose, listed[3]!], 1, 0)).toBeNull();
    expect(carriedChange(listed, 2, 0)).toBeNull();
  });

  test("change nothing within one group or among the rooms in none", () => {
    expect(carried(1, 2)).toBeNull();
    expect(carried(4, 5)).toBeNull();
    expect(carried(1, 1)).toBeNull();
  });

  test("leave their group on the landing place where every unpinned room is in one", () => {
    // 0: head one, 1: 21, 2: 22, 3: head two, 4: the landing place
    expect(carriedChange(roomRuns([21, 22, 31], OPEN, groups), 1, 4)).toEqual(grouped(21, null));
  });

  test("a group's head moves the group before the head it lands above", () => {
    expect(carried(3, 0)).toEqual({ kind: "reorder", list: "roomGroups", id: "two", before: "one" });
    expect(carried(0, 5)).toEqual({ kind: "reorder", list: "roomGroups", id: "one", before: null });
    expect(carried(0, 2)).toBeNull();
  });

  test("let go on a room in no group make a group of the two, and on a group or its room join it", () => {
    const joined = (from: number, onto: number) => joinedChange(places, from, onto, () => "made");

    expect(joined(4, 5)).toEqual({ kind: "add-group", id: "made", name: null, colour: "sky", rooms: [42, 41] });
    expect(joined(1, 5)).toEqual({ kind: "add-group", id: "made", name: null, colour: "sky", rooms: [42, 21] });
    expect(joined(4, 3)).toEqual(grouped(41, "two"));
    expect(joined(4, 2)).toEqual(grouped(41, "one"));
    expect(joined(1, 0)).toBeNull();
    expect(joined(1, 2)).toBeNull();
    expect(joined(0, 5)).toBeNull();
  });
});
