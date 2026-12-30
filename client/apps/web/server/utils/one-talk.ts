// One live talk for each account (docs/web.md, 「One talk for each account」): a talk is known by its name, which a
// socket opened again brings along, and the one named last closes those of the one before it.

export interface TalkSocketHeld {
  /** Another talk of the account took this one's place; `key` is what that talk's sockets are counted under. */
  superseded(key: string): void;
}

// How long a name is remembered once another took its place. A browser counts how long it opens a broken socket again
// from when it notices the break, which a sleeping phone does late, and no name is ever used anew.
const REPLACED_KEPT_MS = 86_400_000;

interface Talks {
  latest: string;
  // What the sockets of the latest talk are counted under.
  key: string;
  sockets: Set<TalkSocketHeld>;
  // When each earlier name was replaced.
  replaced: Map<string, number>;
}

const accounts = new Map<string, Talks>();

/** What the talk that took the place of the talk `name` is counted under; null where none did. */
export function replacedBy(account: string, name: string): string | null {
  const talks = accounts.get(account);

  return talks?.replaced.has(name) === true ? talks.key : null;
}

/** Holds the socket as one of the account's talk `name`, one not replaced, closing those of the talk before it. */
export function holdTalk(account: string, name: string, key: string, socket: TalkSocketHeld, now = Date.now()): void {
  const talks = accounts.get(account) ?? { latest: name, key, sockets: new Set(), replaced: new Map<string, number>() };

  accounts.set(account, talks);

  if (talks.latest !== name) {
    const before = talks.sockets;

    for (const [earlier, at] of talks.replaced) if (now - at > REPLACED_KEPT_MS) talks.replaced.delete(earlier);

    talks.replaced.set(talks.latest, now);
    talks.latest = name;
    talks.key = key;
    talks.sockets = new Set();

    for (const one of before) one.superseded(key);
  }

  talks.sockets.add(socket);
}

/** The socket no longer stands for its account's talk: it closed, or its talk was ended. */
export function unholdTalk(account: string, socket: TalkSocketHeld): void {
  accounts.get(account)?.sockets.delete(socket);
}
