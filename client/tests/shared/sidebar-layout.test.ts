import { describe, expect, test } from "bun:test";

import {
  arrangedApps,
  changedLayout,
  FOLDERS_MOST,
  initialLayout,
  LIST_MOST,
  NAME_MOST,
  readSidebarChange,
  readSidebarLayout
} from "../../apps/web/shared/sidebar-layout";

import type { SidebarChange, SidebarLayout } from "../../apps/web/shared/sidebar-layout";

// A reader's sidebar arrangement, one change at a time (docs/accounts.md, 「A person's sidebar arrangement」).

// By name, as the draw takes them.
const APPS = [
  { to: "/alpha", section: "application" },
  { to: "/beta", section: "administration" },
  { to: "/delta", section: "application" },
  { to: "/gamma", section: "application" }
] as const;

function after(...changes: SidebarChange[]): SidebarLayout {
  return changes.reduce((layout, change) => {
    const changed = changedLayout(layout, change);

    if (typeof changed === "string") throw new Error(`${change.kind}: ${changed}`);

    return changed;
  }, initialLayout());
}

const standing = (layout: SidebarLayout) => Object.fromEntries(arrangedApps(layout, APPS).folders.map(({ folder, apps }) => [folder.id, apps.map((app) => app.to)]));
const listed = (layout: SidebarLayout, id: string) => layout.appFolders.find((folder) => folder.id === id)!.apps;

const folder: SidebarChange = { kind: "add-folder", id: "own", name: "Work", colour: "teal", apps: [] };

describe("app folders", () => {
  test("an app no folder lists stands in its section's default folder", () => {
    expect(standing(initialLayout())).toEqual({ administration: ["/beta"], application: ["/alpha", "/delta", "/gamma"], mine: [] });
  });

  test("a dropped folder's apps go back to their default folders", () => {
    const layout = after(folder, { kind: "move-app", app: "/alpha", folder: "own" }, { kind: "drop", list: "appFolders", id: "own" });

    expect(standing(layout)).toEqual(standing(initialLayout()));
  });

  test("a default folder is not dropped", () => {
    expect(changedLayout(initialLayout(), { kind: "drop", list: "appFolders", id: "application" })).toBe("invalid");
  });

  test("placing an app keeps the reader's order, and a new app stands last by name", () => {
    const layout = after({ kind: "place-app", app: "/gamma", folder: "application", shown: ["/gamma", "/alpha"] });

    expect(standing(layout).application).toEqual(["/gamma", "/alpha", "/delta"]);
    expect(standing(after({ kind: "sort", folder: "application", order: "own", shown: ["/gamma"] }, { kind: "sort", folder: "application", order: "name" })).application).toEqual(["/alpha", "/delta", "/gamma"]);
  });

  test("an app moved into a folder keeps the folder's own way of ordering", () => {
    expect(after(folder, { kind: "move-app", app: "/alpha", folder: "own" }).appFolders.at(-1)).toMatchObject({ order: "name", apps: ["/alpha"] });
  });

  test("an order read before another device moved an app does not move it back", () => {
    const moved = after(folder, { kind: "move-app", app: "/delta", folder: "own" });
    const stale = changedLayout(moved, { kind: "place-app", app: "/gamma", folder: "application", shown: ["/gamma", "/delta", "/alpha"] }) as SidebarLayout;

    expect(listed(stale, "own")).toEqual(["/delta"]);
    expect(listed(stale, "application")).toEqual(["/gamma", "/alpha"]);

    const gone = changedLayout(after(folder, { kind: "move-app", app: "/alpha", folder: "own" }), { kind: "sort", folder: "own", order: "own", shown: ["/delta", "/alpha"] }) as SidebarLayout;

    expect(listed(gone, "own")).toEqual(["/alpha"]);
  });

  test("a hidden app keeps its place while the others are ordered, and is drawn apart", () => {
    const layout = after(
      folder,
      { kind: "move-app", app: "/alpha", folder: "own" },
      { kind: "move-app", app: "/delta", folder: "own" },
      { kind: "move-app", app: "/gamma", folder: "own" },
      { kind: "hide-app", app: "/delta", hidden: true },
      { kind: "place-app", app: "/gamma", folder: "own", shown: ["/gamma", "/alpha"] }
    );

    expect(listed(layout, "own")).toEqual(["/gamma", "/delta", "/alpha"]);
    expect(arrangedApps(layout, APPS).hidden.map((app) => app.to)).toEqual(["/delta"]);
    expect(standing(layout).own).toEqual(["/gamma", "/alpha"]);

    const within = changedLayout(layout, { kind: "place-app", app: "/gamma", folder: "own", shown: ["/alpha", "/gamma"] }) as SidebarLayout;

    expect(listed(within, "own")).toEqual(["/alpha", "/delta", "/gamma"]);
  });
});

describe("room groups", () => {
  const two: SidebarChange = { kind: "add-group", id: "one", name: null, colour: null, rooms: [-1, -2] };

  test("a room stands in one group", () => {
    const layout = after(two, { kind: "add-group", id: "two", name: null, colour: null, rooms: [-2, -3] }, { kind: "group-room", room: -1, group: "two" });

    expect(layout.roomGroups.map((group) => group.rooms)).toEqual([[], [-2, -3, -1]]);
  });

  test("a dropped or left group gives its room back to the room list", () => {
    expect(after(two, { kind: "drop", list: "roomGroups", id: "one" }).roomGroups).toEqual([]);
    expect(after(two, { kind: "group-room", room: -1, group: null }).roomGroups[0]!.rooms).toEqual([-2]);
  });

  test("a change naming a group that is gone is refused", () => {
    expect(changedLayout(initialLayout(), { kind: "group-room", room: -1, group: "one" })).toBe("invalid");
    expect(changedLayout(after(two), two)).toBe("invalid");
  });
});

describe("ceilings and reset", () => {
  test("a name, a list or a count of folders past its ceiling is refused", () => {
    const many = Array.from({ length: LIST_MOST + 1 }, (_, at) => at);
    const folders = after(...Array.from({ length: FOLDERS_MOST - 3 }, (_, at): SidebarChange => ({ kind: "add-folder", id: `f${at}`, name: null, colour: null, apps: [] })));

    expect(changedLayout(initialLayout(), { kind: "add-folder", id: "own", name: "a".repeat(NAME_MOST + 1), colour: null, apps: [] })).toBe("full");
    expect(changedLayout(initialLayout(), { kind: "add-group", id: "one", name: null, colour: null, rooms: many })).toBe("full");
    expect(changedLayout(folders, folder)).toBe("full");
  });

  test("a reset brings the first arrangement back", () => {
    expect(after(folder, { kind: "hide-app", app: "/alpha", hidden: true }, { kind: "show-agents", shown: false }, { kind: "reset" })).toEqual(initialLayout());
  });
});

describe("what comes from outside", () => {
  test("a change that states no change is none", () => {
    for (const value of [null, {}, { kind: "drop", list: "other", id: "one" }, { ...folder, colour: "black" }, { ...folder, id: "A B" }, { kind: "move-app", app: "", folder: "own" }]) {
      expect(readSidebarChange(value)).toBeNull();
    }

    expect(readSidebarChange(folder)).toEqual(folder);
  });

  test("a stored document keeps the default folders, one folder to an app and one group to a room", () => {
    const read = readSidebarLayout({
      appFolders: [{ id: "own", order: "own", apps: ["/alpha"] }, { id: "application", apps: ["/alpha", "/delta"] }],
      roomGroups: [{ id: "one", rooms: [1, 2] }, { id: "two", rooms: [2] }]
    });

    expect(read.appFolders.map((one) => [one.id, one.apps])).toEqual([["own", ["/alpha"]], ["application", ["/delta"]], ["administration", []], ["mine", []]]);
    expect(read.roomGroups.map((group) => group.rooms)).toEqual([[1, 2], []]);
    expect(readSidebarLayout("not a document")).toEqual(initialLayout());
  });
});
