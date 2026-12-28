import { changeBook, heldByAccount } from "./change-book";

import { changedPins } from "#shared/pinned-rooms";

import type { PinChange } from "#shared/pinned-rooms";
import type { ComputedRef } from "vue";
import type { ChangeBook, ChangeStore } from "./change-book";

// The reader's own pinned rooms as one browser tab holds them (docs/web.md, 「Sidebar」), kept as a change book keeps
// a value: a change is one room's, never the whole list.

/** Where the pinned rooms are kept: read whole, and changed one room at a time, each change answering the list it left. */
export type PinnedRoomsStore = ChangeStore<number[], PinChange>;

export interface PinnedRoomsBook extends Omit<ChangeBook<number[], PinChange>, "value"> {
  /** The rooms pinned, first to last, with every change on its way already made; none before the first answer. */
  rooms: ComputedRef<number[]>;
}

export function pinnedRoomsBook(store: PinnedRoomsStore): PinnedRoomsBook {
  // A change past the ceiling is the server's to refuse, and shows nothing meanwhile.
  const { value, ...book } = changeBook({ name: "the list of pinned rooms", store, changed: changedPins, empty: [] });

  return { ...book, rooms: value };
}

const held = heldByAccount<PinnedRoomsBook>();

/** The tab's one book of an account's pinned rooms, opened over the store where the tab holds none of that account. */
export function heldPinnedRoomsBook(account: string, store: PinnedRoomsStore): PinnedRoomsBook {
  return held.of(account, () => pinnedRoomsBook(store));
}

/** The tab's book let go of as the login changes. */
export function forgetPinnedRooms(): void {
  held.forget();
}
