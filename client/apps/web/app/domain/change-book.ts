import { computed, shallowRef } from "vue";

import type { ComputedRef, Ref } from "vue";

// A value of the reader's own that the server keeps, as one browser tab holds it (docs/web.md, 「Sidebar」): what the
// server last answered, and the changes on their way to it. A change is one thing's, never the whole value, so a
// value read late or not at all is never written over the server's.

/** Where the value is kept: read whole, and changed one change at a time, each answering the value it left. */
export interface ChangeStore<Value, Change> {
  read: () => Promise<Value>;
  change: (change: Change) => Promise<Value>;
}

export interface ChangeBook<Value, Change> {
  /** The value with every change on its way already made; the empty one before the first answer. */
  value: ComputedRef<Value>;
  /** Whether the server has answered the value at all. */
  known: ComputedRef<boolean>;
  reading: Readonly<Ref<boolean>>;
  /** Why the last read brought nothing, or null; the value it answered before that stands. */
  failure: Readonly<Ref<unknown>>;
  /** Reads the value again, once the changes on their way are answered. A read that fails is told by `failure`. */
  read: () => Promise<void>;
  /** Makes one change after those before it. One refused is taken back alone, rejects, and has the value read again. */
  change: (change: Change) => Promise<void>;
  /** Asks nothing of the server from here on: a change still waiting its turn rejects unsent, and no read is made. */
  close: () => void;
}

export interface ChangeBookOf<Value, Change> {
  /** What the value is, as an error names it. */
  name: string;
  store: ChangeStore<Value, Change>;
  /** The value with one change made, or null where the server is the one to refuse it. */
  changed: (value: Value, change: Change) => Value | null;
  empty: Value;
  /** What the server answered before the book was opened. */
  answered?: Value;
}

export function changeBook<Value, Change extends object>({ name, store, changed, empty, answered }: ChangeBookOf<Value, Change>): ChangeBook<Value, Change> {
  const kept = shallowRef<{ value: Value } | null>(answered === undefined ? null : { value: answered });
  const waiting = shallowRef<Change[]>([]);
  const reading = shallowRef(false);
  const failure = shallowRef<unknown>(null);
  // The read whose answer counts: a later read and a change each leave the ones before them behind.
  let current = 0;
  // Whether a read was asked for, or left behind, that no change's answer stands in for.
  let owed = false;
  let closed = false;
  let line: Promise<void> = Promise.resolve();

  async function read(): Promise<void> {
    if (closed) return;

    if (waiting.value.length > 0) {
      owed = true;

      return;
    }

    const mine = ++current;

    reading.value = true;

    try {
      const value = await store.read();

      if (mine !== current) return;

      kept.value = { value };
      failure.value = null;
    } catch (error) {
      if (mine !== current) return;

      failure.value = error ?? new Error(`${name} could not be read`);
    }

    reading.value = false;
  }

  async function send(change: Change): Promise<void> {
    try {
      if (closed) throw new Error(`${name} was let go of`);

      kept.value = { value: await store.change(change) };
      failure.value = null;
    } catch (error) {
      owed = true;

      throw error;
    } finally {
      waiting.value = waiting.value.filter((one) => one !== change);

      if (owed && waiting.value.length === 0) {
        owed = false;
        void read();
      }
    }
  }

  function change(asked: Change): Promise<void> {
    if (kept.value === null) return Promise.reject(new Error(`${name} is not read yet`));

    if (reading.value) {
      current += 1;
      reading.value = false;
      owed = true;
    }

    const own = { ...asked };

    waiting.value = [...waiting.value, own];

    const sent = line.then(() => send(own));

    line = sent.catch(() => undefined);

    return sent;
  }

  return {
    value: computed(() => waiting.value.reduce((value, one) => changed(value, one) ?? value, kept.value === null ? empty : kept.value.value)),
    known: computed(() => kept.value !== null),
    reading,
    failure,
    read,
    change,
    close: () => {
      closed = true;
    }
  };
}

/** The tab's one book of the account signed in, so every screen that shows the value shows and changes one. */
export function heldByAccount<Book extends { close: () => void }>(): { of: (account: string, open: () => Book) => Book; forget: () => void } {
  let held: { account: string; book: Book } | null = null;

  return {
    of: (account, open) => {
      if (held?.account !== account) held = { account, book: open() };

      return held.book;
    },
    // Let go of as the login changes, so the next login reads its own and nothing asked for by the one before it goes
    // out under it.
    forget: () => {
      held?.book.close();
      held = null;
    }
  };
}
