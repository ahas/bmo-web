import { PAGING } from "#shared/config";

import { droppedCopies, indexedShelf, keptStore } from "./kept-store";

import type { KeptStamp } from "./kept-store";
import type { ArchivedMessage } from "#shared/types";

export { holds } from "./kept-store";
export type { KeptStamp } from "./kept-store";

// Each room's newest messages, kept in this browser so that a room opened again stands before its read answers
// (docs/web.md, 「Room screen」, the saved copy).

/** How many rooms' copies are kept, the ones saved last. */
export const KEPT_ROOMS = 50;

export interface KeptPage {
  messages: ArchivedMessage[];
  hasMore: boolean;
  // The height the input bar took, which the screen keeps clear until it knows whether the bar stands.
  foot: number;
}

export interface RoomKeptStore {
  load: (login: string, chatId: number) => Promise<KeptPage | null>;
  // Written only for the login the last purge named.
  save: (login: string, chatId: number, page: KeptPage) => Promise<void>;
  forget: (login: string, chatId: number) => Promise<void>;
  // Every copy that is not this login's of this build is let go of; with nobody signed in, every copy.
  purge: (login: string | null) => Promise<void>;
}

/** The keys of the copies to let go of: another login's, another build's, and those past the rooms kept. */
export function droppedRooms(stamps: readonly KeptStamp[], login: string | null, build: string): string[] {
  return droppedCopies(stamps, login, build, KEPT_ROOMS);
}

/** The newest of the messages held, as a copy keeps them. */
export function keptPage(messages: readonly ArchivedMessage[], older: boolean, foot: number): KeptPage {
  return { messages: messages.slice(-PAGING.defaultSize), hasMore: older || messages.length > PAGING.defaultSize, foot };
}

function roomKeptStore(build: string): RoomKeptStore {
  const store = keptStore<KeptPage>(indexedShelf("bmo-rooms", "rooms"), build, KEPT_ROOMS);

  return {
    load: (login, chatId) => store.load(login, String(chatId)),
    save: (login, chatId, page) => store.save(login, String(chatId), page),
    forget: (login, chatId) => store.forget(login, String(chatId)),
    purge: store.purge
  };
}

let shared: RoomKeptStore | null = null;

/** The tab's one store, so every write stands in one line. */
export function useKeptRooms(): RoomKeptStore {
  return (shared ??= roomKeptStore(useRuntimeConfig().app.buildId));
}
