// How one reader arranged their own sidebar (docs/web.md, 「Sidebar」): the folders their apps stand in, the apps they
// hid, the groups they made of rooms and the agents they show. The console keeps one document to a login and changes
// it one change at a time, the browser and the server applying a change the same way. An app, a room or an agent the
// document names and the console no longer lists is not drawn, and stays in the document.

// The folders that always stand, each the place of the apps of its own section that no folder lists.
export const DEFAULT_FOLDERS = ["administration", "application", "mine"] as const;

export type DefaultFolder = (typeof DEFAULT_FOLDERS)[number];

export const FOLDER_COLOURS = ["red", "orange", "amber", "emerald", "teal", "sky", "violet", "pink"] as const;

export type FolderColour = (typeof FOLDER_COLOURS)[number];

// The ceilings that keep one reader's document from growing without bound.
export const NAME_MOST = 40;
export const FOLDERS_MOST = 100;
export const LIST_MOST = 500;
// The longest address or registration name an entry is taken by.
const KEY_MOST = 200;

const FOLDER_ID = /^[a-z0-9-]{1,36}$/;

export interface Folder {
  id: string;
  // Null stands for the language's own word for the folder.
  name: string | null;
  colour: FolderColour | null;
}

export type AppOrder = "name" | "own";

export interface AppFolder extends Folder {
  order: AppOrder;
  // The addresses of the apps put in the folder, in the reader's order where the folder keeps one.
  apps: string[];
}

export interface RoomGroup extends Folder {
  rooms: number[];
}

export interface SidebarLayout {
  appFolders: AppFolder[];
  hiddenApps: string[];
  roomGroups: RoomGroup[];
  agents: { shown: boolean; hidden: string[] };
}

export type FolderList = "appFolders" | "roomGroups";

/**
 * One change of a reader's arrangement. A new folder or group carries the id its maker chose, so the browser and the
 * server make the same one. `shown` is the apps the folder shows, in the order the change leaves them.
 */
export type SidebarChange =
  | { kind: "add-folder"; id: string; name: string | null; colour: FolderColour | null; apps: string[] }
  | { kind: "add-group"; id: string; name: string | null; colour: FolderColour | null; rooms: number[] }
  | { kind: "restyle"; list: FolderList; id: string; name: string | null; colour: FolderColour | null }
  | { kind: "drop"; list: FolderList; id: string }
  | { kind: "reorder"; list: FolderList; id: string; before: string | null }
  | { kind: "place-app"; app: string; folder: string; shown: string[] }
  | { kind: "move-app"; app: string; folder: string }
  | { kind: "sort"; folder: string; order: "name" }
  | { kind: "sort"; folder: string; order: "own"; shown: string[] }
  | { kind: "hide-app"; app: string; hidden: boolean }
  | { kind: "group-room"; room: number; group: string | null }
  | { kind: "show-agent"; agent: string; shown: boolean }
  | { kind: "show-agents"; shown: boolean }
  | { kind: "reset" };

/** Why a change was not made: it names what the document cannot take, or it would pass a ceiling. */
export type ChangeRefusal = "invalid" | "full";

export function initialLayout(): SidebarLayout {
  return {
    appFolders: DEFAULT_FOLDERS.map(defaultFolder),
    hiddenApps: [],
    roomGroups: [],
    agents: { shown: true, hidden: [] }
  };
}

/** The arrangement with one change made, or why it cannot be. */
export function changedLayout(layout: SidebarLayout, change: SidebarChange): SidebarLayout | ChangeRefusal {
  const changed = applied(layout, change);

  if (changed === null) return "invalid";

  return overfull(changed) ? "full" : changed;
}

function applied(layout: SidebarLayout, change: SidebarChange): SidebarLayout | null {
  switch (change.kind) {
    case "add-folder": {
      const { id, name, colour, apps } = change;

      if (layout.appFolders.some((folder) => folder.id === id)) return null;

      return { ...layout, appFolders: [...withoutApps(layout.appFolders, apps), { id, name, colour, order: "name", apps: [...new Set(apps)] }] };
    }
    case "add-group": {
      const { id, name, colour, rooms } = change;

      if (layout.roomGroups.some((group) => group.id === id)) return null;

      return { ...layout, roomGroups: [...withoutRooms(layout.roomGroups, rooms), { id, name, colour, rooms: [...new Set(rooms)] }] };
    }
    case "restyle": {
      const { id, name, colour } = change;

      return inList(layout, change.list, id, <T extends Folder>(list: T[]) => list.map((one) => (one.id === id ? { ...one, name, colour } : one)));
    }
    case "drop":
      if (change.list === "appFolders" && isDefaultFolder(change.id)) return null;

      return inList(layout, change.list, change.id, <T extends Folder>(list: T[]) => list.filter((one) => one.id !== change.id));
    case "reorder":
      return inList(layout, change.list, change.id, <T extends Folder>(list: T[]) => putBefore(list, change.id, change.before));
    case "place-app":
      return inFolder(layout, change.folder, (folders, target) => {
        // The folder taking the app is ordered as it stood, so an app moved within it shifts no other's place.
        const placed: AppFolder = { ...target, order: "own", apps: ordered(folders, target, change.shown, change.app) };

        return withoutApps(folders, [change.app]).map((folder) => (folder.id === target.id ? placed : folder));
      });
    case "move-app":
      return inFolder(layout, change.folder, (folders, target) =>
        withoutApps(folders, [change.app]).map((folder) => (folder.id === target.id ? { ...folder, apps: [...folder.apps, change.app] } : folder))
      );
    case "sort":
      return inFolder(layout, change.folder, (folders, target) =>
        folders.map((folder) => {
          if (folder.id !== target.id) return folder;

          return change.order === "name" ? { ...folder, order: change.order } : { ...folder, order: change.order, apps: ordered(folders, folder, change.shown, null) };
        })
      );
    case "hide-app":
      return { ...layout, hiddenApps: toggled(layout.hiddenApps, change.app, change.hidden) };
    case "group-room": {
      const { room, group } = change;

      if (group !== null && !layout.roomGroups.some((one) => one.id === group)) return null;

      return {
        ...layout,
        roomGroups: layout.roomGroups.map((one) => {
          if (one.id !== group) return { ...one, rooms: one.rooms.filter((held) => held !== room) };

          return one.rooms.includes(room) ? one : { ...one, rooms: [...one.rooms, room] };
        })
      };
    }
    case "show-agent":
      return { ...layout, agents: { ...layout.agents, hidden: toggled(layout.agents.hidden, change.agent, !change.shown) } };
    case "show-agents":
      return { ...layout, agents: { ...layout.agents, shown: change.shown } };
    case "reset":
      return initialLayout();
  }
}

/**
 * The apps a folder lists once `shown` is made their order. Only `moved` changes folders, so an app of `shown` that
 * another folder lists, or that a folder of the reader's own making does not, was moved elsewhere since the sender
 * read it and is passed over. An app the folder lists and does not show keeps its place.
 */
function ordered(folders: readonly AppFolder[], folder: AppFolder, shown: readonly string[], moved: string | null): string[] {
  const listed = new Set(folders.flatMap((one) => (one.id === folder.id ? [] : one.apps)));
  const own = new Set(folder.apps);
  const takes = (app: string) => app === moved || own.has(app) || (isDefaultFolder(folder.id) && !listed.has(app));
  const order = [...new Set(shown.filter(takes))];
  const placed = new Set(order);
  let next = 0;
  const kept = folder.apps.map((app) => (placed.has(app) ? order[next++]! : app));
  const apps = [...kept, ...order.slice(next)];

  return moved === null || apps.includes(moved) ? apps : [...apps, moved];
}

function withoutApps(folders: readonly AppFolder[], apps: readonly string[]): AppFolder[] {
  const gone = new Set(apps);

  return folders.map((folder) => ({ ...folder, apps: folder.apps.filter((app) => !gone.has(app)) }));
}

function withoutRooms(groups: readonly RoomGroup[], rooms: readonly number[]): RoomGroup[] {
  const gone = new Set(rooms);

  return groups.map((group) => ({ ...group, rooms: group.rooms.filter((room) => !gone.has(room)) }));
}

function inFolder(layout: SidebarLayout, id: string, change: (folders: AppFolder[], target: AppFolder) => AppFolder[]): SidebarLayout | null {
  const target = layout.appFolders.find((folder) => folder.id === id);

  return target === undefined ? null : { ...layout, appFolders: change(layout.appFolders, target) };
}

function inList(layout: SidebarLayout, list: FolderList, id: string, change: <T extends Folder>(list: T[]) => T[]): SidebarLayout | null {
  if (!layout[list].some((one) => one.id === id)) return null;

  return list === "appFolders" ? { ...layout, appFolders: change(layout.appFolders) } : { ...layout, roomGroups: change(layout.roomGroups) };
}

// A `before` that names nothing else in the list stands for its end.
function putBefore<T extends Folder>(list: T[], id: string, before: string | null): T[] {
  if (before === id) return list;

  const moved = list.filter((one) => one.id === id);
  const others = list.filter((one) => one.id !== id);
  const at = others.findIndex((one) => one.id === before);

  return others.toSpliced(at === -1 ? others.length : at, 0, ...moved);
}

function toggled(list: readonly string[], key: string, held: boolean): string[] {
  if (!held) return list.filter((one) => one !== key);

  return list.includes(key) ? [...list] : [...list, key];
}

function overfull({ appFolders, hiddenApps, roomGroups, agents }: SidebarLayout): boolean {
  const lists = [hiddenApps, agents.hidden, ...appFolders.map((folder) => folder.apps), ...roomGroups.map((group) => group.rooms)];
  const named = [...appFolders, ...roomGroups].some((one) => one.name !== null && [...one.name].length > NAME_MOST);

  return named || appFolders.length > FOLDERS_MOST || roomGroups.length > FOLDERS_MOST || lists.some((list) => list.length > LIST_MOST);
}

/** The change a request names, or null where it names none. Its ceilings are `changedLayout`'s to judge. */
export function readSidebarChange(value: unknown): SidebarChange | null {
  if (!isRecord(value)) return null;

  const { kind, id, list, name, colour, app, folder, order, shown, room, group, agent, before, hidden, apps, rooms } = value;

  switch (kind) {
    case "add-folder":
      return isFolderId(id) && isName(name) && isColour(colour) && allOf(apps, isKey) ? { kind, id, name, colour, apps } : null;
    case "add-group":
      return isFolderId(id) && isName(name) && isColour(colour) && allOf(rooms, isRoom) ? { kind, id, name, colour, rooms } : null;
    case "restyle":
      return isList(list) && isFolderId(id) && isName(name) && isColour(colour) ? { kind, list, id, name, colour } : null;
    case "drop":
      return isList(list) && isFolderId(id) ? { kind, list, id } : null;
    case "reorder":
      return isList(list) && isFolderId(id) && (before === null || isFolderId(before)) ? { kind, list, id, before } : null;
    case "place-app":
      return isKey(app) && isFolderId(folder) && allOf(shown, isKey) ? { kind, app, folder, shown } : null;
    case "move-app":
      return isKey(app) && isFolderId(folder) ? { kind, app, folder } : null;
    case "sort":
      if (!isFolderId(folder)) return null;
      if (order === "name") return { kind, folder, order };

      return order === "own" && allOf(shown, isKey) ? { kind, folder, order, shown } : null;
    case "hide-app":
      return isKey(app) && typeof hidden === "boolean" ? { kind, app, hidden } : null;
    case "group-room":
      return isRoom(room) && (group === null || isFolderId(group)) ? { kind, room, group } : null;
    case "show-agent":
      return isKey(agent) && typeof shown === "boolean" ? { kind, agent, shown } : null;
    case "show-agents":
      return typeof shown === "boolean" ? { kind, shown } : null;
    case "reset":
      return { kind };
    default:
      return null;
  }
}

/**
 * A stored document as the arrangement it states: the three default folders always stand, an app stands in one
 * folder and a room in one group, and what does not read is left out.
 */
export function readSidebarLayout(value: unknown): SidebarLayout {
  const stored = isRecord(value) ? value : {};
  const listedApps = new Set<string>();
  const groupedRooms = new Set<number>();
  const appFolders = readFolders(stored.appFolders, (folder, one): AppFolder => ({
    ...folder,
    order: one.order === "own" ? "own" : "name",
    apps: claimed(one.apps, isKey, listedApps)
  }));
  const missing = DEFAULT_FOLDERS.filter((id) => !appFolders.some((folder) => folder.id === id));
  const agents = isRecord(stored.agents) ? stored.agents : {};

  return {
    appFolders: [...appFolders, ...missing.map(defaultFolder)],
    hiddenApps: claimed(stored.hiddenApps, isKey, new Set()),
    roomGroups: readFolders(stored.roomGroups, (group, one): RoomGroup => ({ ...group, rooms: claimed(one.rooms, isRoom, groupedRooms) })),
    agents: { shown: agents.shown !== false, hidden: claimed(agents.hidden, isKey, new Set()) }
  };
}

function readFolders<T extends Folder>(value: unknown, read: (folder: Folder, one: Record<string, unknown>) => T): T[] {
  const ids = new Set<string>();

  return (Array.isArray(value) ? value : []).flatMap((one: unknown) => {
    if (!isRecord(one) || !isFolderId(one.id) || ids.has(one.id)) return [];

    ids.add(one.id);

    return [read({ id: one.id, name: isName(one.name) ? one.name : null, colour: isColour(one.colour) ? one.colour : null }, one)];
  });
}

/** The entries of a stored list that read and that nothing before them claimed. */
function claimed<T>(value: unknown, reads: (one: unknown) => one is T, taken: Set<T>): T[] {
  return (Array.isArray(value) ? value : []).filter((one: unknown): one is T => {
    if (!reads(one) || taken.has(one)) return false;

    taken.add(one);

    return true;
  });
}

/**
 * The apps as the folders draw them, in the folders' order: each folder with the apps it shows, and the hidden apps
 * apart. `apps` come ordered by name. A folder keeping the reader's order stands the apps it has not placed last,
 * by name.
 */
export function arrangedApps<App extends { to: string; section: DefaultFolder }>(
  layout: SidebarLayout,
  apps: readonly App[]
): { folders: { folder: AppFolder; apps: App[] }[]; hidden: App[] } {
  const hidden = new Set(layout.hiddenApps);
  const listed = new Map(layout.appFolders.flatMap((folder) => folder.apps.map((app) => [app, folder.id] as const)));
  const folders = layout.appFolders.map((folder) => {
    const standing = apps.filter((app) => !hidden.has(app.to) && (listed.get(app.to) ?? app.section) === folder.id);
    const place = (app: App) => {
      const at = folder.apps.indexOf(app.to);

      return at === -1 ? folder.apps.length : at;
    };

    return { folder, apps: folder.order === "own" ? standing.toSorted((one, other) => place(one) - place(other)) : standing };
  });

  return { folders, hidden: apps.filter((app) => hidden.has(app.to)) };
}

/** A row of the sidebar's list of folders and apps: a folder's head, or an app standing under one. */
export type SidebarRow = { kind: "folder"; folder: string } | { kind: "app"; folder: string; app: string };

/** A folder as it is drawn: how it orders its apps, whether it stands open and the apps it shows. */
export interface DrawnFolder {
  id: string;
  order: AppOrder;
  open: boolean;
  apps: readonly string[];
}

/**
 * What a carried row changes where it is set down, or null where it changes nothing. A head lands before the next head
 * under it. An app goes to the folder whose head stands above it, the first folder where none does; in a folder it
 * already stands in, or one that keeps the reader's order, it takes the place it was set down at.
 */
export function carriedSidebarChange(rows: readonly SidebarRow[], folders: readonly DrawnFolder[], from: number, to: number): SidebarChange | null {
  const carried = rows[from];

  if (carried === undefined || from === to || to < 0 || to >= rows.length) return null;

  const moved = rows.toSpliced(from, 1).toSpliced(to, 0, carried);
  const isHead = (row: SidebarRow) => row.kind === "folder";

  if (carried.kind === "folder") {
    const under = (list: readonly SidebarRow[], at: number) => list.slice(at + 1).find(isHead)?.folder ?? null;
    const before = under(moved, to);

    return before === under(rows, from) ? null : { kind: "reorder", list: "appFolders", id: carried.folder, before };
  }

  const above = moved.slice(0, to).findLast(isHead);
  const head = above ?? moved.find(isHead);
  const target = folders.find((folder) => folder.id === head?.folder);

  if (target === undefined) return null;

  const { app } = carried;
  const same = target.id === carried.folder;

  if (!same && (target.order === "name" || !target.open)) return { kind: "move-app", app, folder: target.id };

  const shown = target.apps.filter((one) => one !== app).toSpliced(above === undefined ? 0 : to - moved.indexOf(above) - 1, 0, app);

  if (same && shown.every((one, at) => one === target.apps[at])) return null;

  return { kind: "place-app", app, folder: target.id, shown };
}

function defaultFolder(id: DefaultFolder): AppFolder {
  return { id, name: null, colour: null, order: "name", apps: [] };
}

export function isDefaultFolder(id: string): boolean {
  return (DEFAULT_FOLDERS as readonly string[]).includes(id);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function allOf<T>(value: unknown, reads: (one: unknown) => one is T): value is T[] {
  return Array.isArray(value) && value.every(reads);
}

function isFolderId(value: unknown): value is string {
  return typeof value === "string" && FOLDER_ID.test(value);
}

function isName(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && value.trim() !== "");
}

function isColour(value: unknown): value is FolderColour | null {
  return value === null || (FOLDER_COLOURS as readonly unknown[]).includes(value);
}

function isKey(value: unknown): value is string {
  return typeof value === "string" && value !== "" && value.length <= KEY_MOST;
}

function isRoom(value: unknown): value is number {
  return Number.isSafeInteger(value);
}

function isList(value: unknown): value is FolderList {
  return value === "appFolders" || value === "roomGroups";
}
