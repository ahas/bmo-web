import { indexedShelf, keptStore } from "./kept-store";

import type { KeptShelf } from "./kept-store";
import type { PanelGoal } from "./todo-goals";
import type { ReadHeadings, TodoConditions } from "./todos";
import type { TodoBoard, TodoTag } from "#shared/types";

// Each TODO board as it was last read, kept in this tab and in this browser so that the panel opened again stands
// before its read answers.

/** How many boards' copies are kept, the ones saved last. */
export const KEPT_BOARDS = 20;

/** The list asked for: a queue's, or "" for the whole board's, narrowed by its conditions and its search. */
export interface BoardQuestion {
  queue: string;
  conditions: TodoConditions;
  query: string;
}

export interface KeptBoard {
  board: TodoBoard;
  goals: PanelGoal[];
  // The tags the rows and the tag line are drawn from; null where they were never read.
  tags: TodoTag[] | null;
  // The headings the board was read under, and how far back its finished lists were read.
  headings: ReadHeadings | null;
  reach: number;
  readAt: number;
  // The row at the top of the view and how far below the top it stood.
  place: { id: string; offset: number } | null;
}

export interface TodoKeptStore {
  load: (login: string, question: BoardQuestion) => Promise<KeptBoard | null>;
  // Held in the tab alone, for what is not worth writing the browser's store over.
  hold: (login: string, question: BoardQuestion, kept: KeptBoard) => void;
  // What a panel nobody is reading read: held in the tab for the one that is opened next. The place a reader left
  // stays, and a board read earlier than the one held is passed over.
  holdUnread: (login: string, question: BoardQuestion, kept: KeptBoard) => void;
  // Written only for the login the last purge named; what a search found is never kept.
  save: (login: string, question: BoardQuestion, kept: KeptBoard) => Promise<void>;
  // Whether the read was refused, which lets the copy go; any other failure keeps it.
  readFailed: (login: string, question: BoardQuestion, error: unknown) => boolean;
  // Every copy that is not this login's of this build is let go of; with nobody signed in, every copy.
  purge: (login: string | null) => Promise<void>;
}

// The reader may no longer read this board, or it is gone.
const REFUSED = [401, 403, 404];

const keyOf = ({ queue, conditions }: BoardQuestion): string =>
  JSON.stringify([queue, conditions.worker, conditions.unfinished, conditions.requester, conditions.question, conditions.tags]);

export function todoKeptStore(shelf: KeptShelf | null, build: string): TodoKeptStore {
  const stored = keptStore<KeptBoard>(shelf, build, KEPT_BOARDS);
  // The holder's boards alone, the one saved last at the end.
  const held = new Map<string, KeptBoard>();
  let holder: string | null = null;

  const remember = (key: string, kept: KeptBoard): void => {
    held.delete(key);
    held.set(key, kept);
    if (held.size > KEPT_BOARDS) held.delete(held.keys().next().value!);
  };

  function hold(login: string, question: BoardQuestion, kept: KeptBoard): boolean {
    if (login !== holder || question.query !== "") return false;

    remember(keyOf(question), kept);

    return true;
  }

  return {
    hold,
    holdUnread: (login, question, kept) => {
      const before = held.get(keyOf(question));

      if (before !== undefined && before.readAt > kept.readAt) return;

      hold(login, question, { ...kept, place: before?.place ?? kept.place });
    },
    load: async (login, question) => {
      if (login !== holder || question.query !== "") return null;

      const key = keyOf(question);
      const kept = held.get(key) ?? (await stored.load(login, key));

      // The login may have changed while the browser was read.
      if (kept === null || login !== holder) return null;
      if (!held.has(key)) remember(key, kept);

      return held.get(key)!;
    },
    save: async (login, question, kept) => {
      if (hold(login, question, kept)) await stored.save(login, keyOf(question), kept);
    },
    readFailed: (login, question, error) => {
      const status = (error as { statusCode?: number } | null)?.statusCode;

      if (status === undefined || !REFUSED.includes(status)) return false;

      held.delete(keyOf(question));
      void stored.forget(login, keyOf(question));

      return true;
    },
    purge: (login) => {
      if (login !== holder) held.clear();
      holder = login;

      return stored.purge(login);
    }
  };
}

let shared: TodoKeptStore | null = null;

/** The tab's one store, so every write stands in one line. */
export function useKeptTodos(): TodoKeptStore {
  return (shared ??= todoKeptStore(indexedShelf("bmo-todos", "boards"), useRuntimeConfig().app.buildId));
}
