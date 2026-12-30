// Copies of what was read, kept in this browser so that a screen opened again stands before its read answers. A copy
// is one login's and one build's: another's is never read.

/** What a copy is judged by. */
export interface KeptStamp {
  key: string;
  login: string;
  build: string;
  savedAt: number;
}

export interface KeptRecord extends KeptStamp {
  value: string;
}

/** Where the copies lie. */
export interface KeptShelf {
  get: (key: string) => Promise<KeptRecord | undefined>;
  all: () => Promise<KeptRecord[]>;
  put: (record: KeptRecord) => Promise<void>;
  delete: (keys: readonly string[]) => Promise<void>;
}

export interface KeptStore<T> {
  load: (login: string, key: string) => Promise<T | null>;
  // Written only for the login the last purge named.
  save: (login: string, key: string, value: T) => Promise<void>;
  forget: (login: string, key: string) => Promise<void>;
  // Every copy that is not this login's of this build is let go of; with nobody signed in, every copy.
  purge: (login: string | null) => Promise<void>;
}

/** Whether a copy may be shown to this login by this build. */
export function holds(stamp: KeptStamp, login: string | null, build: string): boolean {
  return stamp.login === login && stamp.build === build;
}

/** The keys of the copies to let go of: another login's, another build's, and those past the number kept. */
export function droppedCopies(stamps: readonly KeptStamp[], login: string | null, build: string, kept: number): string[] {
  const staying = new Set(
    stamps
      .filter((stamp) => holds(stamp, login, build))
      .sort((one, other) => other.savedAt - one.savedAt)
      .slice(0, kept)
      .map((stamp) => stamp.key)
  );

  return stamps.filter((stamp) => !staying.has(stamp.key)).map((stamp) => stamp.key);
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
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

/** An IndexedDB store as a shelf, or null in a browser that keeps nothing. */
export function indexedShelf(database: string, store: string): KeptShelf | null {
  if (typeof indexedDB === "undefined") return null;

  let opened: Promise<IDBDatabase> | null = null;

  const open = (): Promise<IDBDatabase> => {
    const request = indexedDB.open(database, 1);

    request.onupgradeneeded = () => {
      request.result.createObjectStore(store, { keyPath: "key" });
    };

    return asked(request);
  };
  const transaction = async (mode: IDBTransactionMode): Promise<IDBTransaction> => (await (opened ??= open())).transaction(store, mode);
  const read = async <T>(request: (records: IDBObjectStore) => IDBRequest<T>): Promise<T> => asked(request((await transaction("readonly")).objectStore(store)));
  const write = async (change: (records: IDBObjectStore) => void): Promise<void> => {
    const writing = await transaction("readwrite");

    change(writing.objectStore(store));
    await done(writing);
  };

  return {
    get: (key) => read((records) => records.get(key) as IDBRequest<KeptRecord | undefined>),
    all: () => read((records) => records.getAll() as IDBRequest<KeptRecord[]>),
    put: (record) => write((records) => records.put(record)),
    delete: (keys) => write((records) => keys.forEach((key) => records.delete(key)))
  };
}

// A browser that keeps nothing opens every screen from its read alone.
function forgetful<T>(): KeptStore<T> {
  return {
    load: async () => null,
    save: async () => undefined,
    forget: async () => undefined,
    purge: async () => undefined
  };
}

/** The copies on a shelf, the `kept` saved last. */
export function keptStore<T>(shelf: KeptShelf | null, build: string, kept: number): KeptStore<T> {
  if (shelf === null) return forgetful();

  let holder: string | null = null;
  // One after another, so a save asked before a purge or a forget never lands after it.
  let queue: Promise<void> = Promise.resolve();

  const keyOf = (login: string, key: string): string => `${login}\n${key}`;

  function queued(write: () => Promise<void>): Promise<void> {
    queue = queue.then(write).catch(() => undefined);

    return queue;
  }

  const drop = async (login: string | null): Promise<void> => shelf.delete(droppedCopies(await shelf.all(), login, build, kept));

  return {
    load: async (login, key) => {
      try {
        await queue;

        const record = await shelf.get(keyOf(login, key));

        return record !== undefined && holds(record, login, build) ? (JSON.parse(record.value) as T) : null;
      } catch {
        return null;
      }
    },
    save: (login, key, value) =>
      queued(async () => {
        if (login !== holder) return;

        await shelf.put({ key: keyOf(login, key), login, build, savedAt: Date.now(), value: JSON.stringify(value) });
        await drop(login);
      }),
    forget: (login, key) => queued(() => shelf.delete([keyOf(login, key)])),
    purge: (login) => {
      holder = login;

      return queued(() => drop(login));
    }
  };
}
