import { isPreviewable } from "./attachments";
import { namedMessages, renumbered } from "./outbox";

import type { ExactMessageId } from "#shared/types";
import type { OutboxItem } from "./outbox";

// The lines on their way, kept in this browser until the archive carries them or they are deleted, so
// a reload, a closed tab or a restarted browser puts each back where it stood and sends on what was
// not yet answered (docs/web.md, the room screen's section on what the browser keeps). A line's state and its file are kept apart: the
// state is written again whenever it changes, the file once.

const DATABASE = "bmo-outbox";
const VERSION = 1;
const LINES = "lines";
const FILES = "files";

// One line as it is kept: everything the row holds but its file, with the room it stands in and its
// place in that room's order.
interface KeptLine extends Omit<OutboxItem, "file"> {
  chatId: number;
  place: number;
  hasFile: boolean;
}

interface KeptFile {
  key: string;
  pickedKey: string;
  file: File;
}

export interface OutboxStore {
  // The lines a room had on their way, in their order.
  load: (chatId: number) => Promise<OutboxItem[]>;
  // The room's lines as they stand now: what changed is written, what is gone is deleted.
  save: (chatId: number, items: readonly OutboxItem[]) => Promise<void>;
  // Every line kept for a room made another room's, beside the ones that room has, each message a line names put under
  // the number `renumber` answers for it. It fails where a line could not be moved, and then none was; done again it
  // moves what is left.
  move: (from: number, to: number, renumber: (messageId: ExactMessageId) => Promise<ExactMessageId>) => Promise<void>;
}

function asked<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function done(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
}

function open(): Promise<IDBDatabase> {
  const request = indexedDB.open(DATABASE, VERSION);

  request.onupgradeneeded = () => {
    const database = request.result;

    database.createObjectStore(LINES, { keyPath: "key" }).createIndex("chatId", "chatId");
    database.createObjectStore(FILES, { keyPath: "key" });
  };

  return asked(request);
}

function kept(chatId: number, held: OutboxItem, place: number): KeptLine {
  const { file, ...line } = held;

  // As plain data: a screen holds its lines deeply reactive, and the database cannot clone a proxy.
  return JSON.parse(JSON.stringify({ ...line, chatId, place, hasFile: file !== null })) as KeptLine;
}

// The written form of a line's state, compared to tell whether it has to be written again.
function stateOf(line: KeptLine): string {
  return JSON.stringify(line);
}

// A browser that keeps nothing — storage refused, a private window that will not open the database —
// still sends: the lines live as long as the screen, as they did before anything was kept.
const forgetful: OutboxStore = {
  load: async () => [],
  save: async () => undefined,
  move: async () => undefined
};

// What could not be kept or read back is told to `failed`, which must not throw; the store goes on without it.
export function outboxStore(
  failed: (doing: "save" | "load", error: unknown) => void,
  preview: (file: File) => string | null = defaultPreview
): OutboxStore {
  if (typeof indexedDB === "undefined") {
    return forgetful;
  }

  let database: Promise<IDBDatabase> | null = null;
  // What this screen last wrote for each line, so only a change is written and only a line this
  // screen knew of is deleted: another tab's lines of the same room are left alone.
  const written = new Map<string, { chatId: number; state: string }>();
  // Writes go one after another, so a later state never lands under an earlier one.
  let queue: Promise<void> = Promise.resolve();

  const db = (): Promise<IDBDatabase> => (database ??= open());

  async function load(chatId: number): Promise<OutboxItem[]> {
    const handle = await db();
    const reading = handle.transaction([LINES, FILES], "readonly");
    const lines = (await asked(reading.objectStore(LINES).index("chatId").getAll(chatId))) as KeptLine[];
    const files = await Promise.all(
      lines.map((line) => (line.hasFile ? (asked(reading.objectStore(FILES).get(line.key)) as Promise<KeptFile | undefined>) : undefined))
    );
    const items: OutboxItem[] = [];

    lines
      .map((line, at) => ({ line, file: files[at] }))
      .sort((one, other) => one.line.startedAt - other.line.startedAt || one.line.place - other.line.place)
      .forEach(({ line, file }) => {
        // A line whose file the browser let go of has nothing left to send.
        if (line.hasFile && file === undefined) {
          return;
        }

        const { chatId: _room, place: _place, hasFile: _hasFile, ...rest } = line;

        written.set(line.key, { chatId, state: stateOf(line) });
        items.push({
          ...rest,
          // A line kept before a send carried mentions has none.
          mentions: line.mentions ?? [],
          file:
            file === undefined
              ? null
              : { key: file.pickedKey, file: file.file, previewUrl: preview(file.file) }
        });
      });

    return items;
  }

  async function write(chatId: number, items: readonly OutboxItem[]): Promise<void> {
    const lines = items.map((held, place) => ({ held, line: kept(chatId, held, place) }));
    const changed = lines.filter(({ line }) => written.get(line.key)?.state !== stateOf(line));
    const standing = new Set(lines.map(({ line }) => line.key));
    const gone = [...written].filter(([key, was]) => was.chatId === chatId && !standing.has(key)).map(([key]) => key);

    if (changed.length === 0 && gone.length === 0) {
      return;
    }

    const handle = await db();
    const writing = handle.transaction([LINES, FILES], "readwrite");

    try {
      for (const { held, line } of changed) {
        if (!written.has(line.key) && held.file !== null) {
          writing
            .objectStore(FILES)
            .put({ key: line.key, pickedKey: held.file.key, file: held.file.file } satisfies KeptFile);
        }

        writing.objectStore(LINES).put(line);
      }

      for (const key of gone) {
        writing.objectStore(LINES).delete(key);
        writing.objectStore(FILES).delete(key);
      }
    } catch (error) {
      // A request that throws leaves the transaction to commit what was asked before it.
      writing.abort();
      throw error;
    }

    await done(writing);

    for (const { line } of changed) {
      written.set(line.key, { chatId, state: stateOf(line) });
    }

    for (const key of gone) {
      written.delete(key);
    }
  }

  async function linesOf(store: IDBObjectStore, chatId: number): Promise<KeptLine[]> {
    return (await asked(store.index("chatId").getAll(chatId))) as KeptLine[];
  }

  // A transaction ends where it waits on anything but itself, so the numbers are asked for before the write begins; a
  // line another tab kept between the two keeps the numbers it names and is moved all the same.
  async function moved(from: number, to: number, renumber: (messageId: ExactMessageId) => Promise<ExactMessageId>): Promise<void> {
    const handle = await db();
    const held = await linesOf(handle.transaction(LINES, "readonly").objectStore(LINES), from);
    const named = [...new Set(held.flatMap(namedMessages))];
    const numbers = new Map(await Promise.all(named.map(async (id) => [id, await renumber(id)] as const)));
    const moving = handle.transaction(LINES, "readwrite");
    const lines = moving.objectStore(LINES);

    for (const line of await linesOf(lines, from)) {
      lines.put({ ...renumbered(line, numbers), chatId: to });
      written.delete(line.key);
    }

    await done(moving);
  }

  return {
    move: async (from, to, renumber) => {
      // A browser that keeps nothing has no line to move.
      if ((await db().catch(() => null)) === null) return;

      const moving = queue.then(async () => await moved(from, to, renumber));

      queue = moving.catch(() => undefined);

      await moving;
    },
    load: (chatId) =>
      load(chatId).catch((error: unknown) => {
        failed("load", error);

        return [];
      }),
    save: (chatId, items) => {
      queue = queue.then(() => write(chatId, items)).catch((error: unknown) => failed("save", error));

      return queue;
    }
  };
}

// The failures already sent to the console's log, each sent once a page.
const unkept = new Set<string>();

/** What a room's store tells its failures to: the browser's console and the console server's log, which can still be
 * read after a phone's browser has gone. The error alone is sent, never a line's words or a file's name. */
export function reportUnkept(chatId: number): (doing: "save" | "load", error: unknown) => void {
  return (doing, error) => {
    console.error(`outbox: the lines on their way failed to ${doing}:`, error);

    const reason = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    const told = `${doing} ${reason}`;

    if (unkept.has(told)) return;

    unkept.add(told);
    void $fetch("/api/client-reports", { method: "POST", body: { kind: "outbox-unkept", doing, chatId, reason } }).catch(() => {
      // Not sent, so the next such failure tries again.
      unkept.delete(told);
    });
  };
}

function defaultPreview(file: File): string | null {
  return isPreviewable(file.type) ? URL.createObjectURL(file) : null;
}
