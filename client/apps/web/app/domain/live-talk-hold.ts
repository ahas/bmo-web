import { liveTalkingState } from "./briefing";

// The live talks of this browser, one at a time (docs/web.md, 「Live talk」). A talking page holds a Web Lock named
// after its room until the talk is off, and says the name to the browser's other pages.
// Nobody says a talk is over: the lock is let go, as also where its page is gone.

const CHANNEL = "bmo-live-talk";
const LOCK_NAME = /^bmo-live-talk:(-?\d+):.+$/;

export interface TalkBrowser {
  // Null on a page that is not secure, which has no microphone either.
  locks: Pick<LockManager, "request" | "query"> | null;
  say: (said: unknown) => void;
  /** Calls back with what other pages say over the channel. */
  hear: (heard: (said: unknown) => void) => void;
}

export interface TalkHold {
  on: () => void;
  off: () => void;
}

export interface LiveTalks {
  /** `taken` is called as a talk begins on another page while this hold is on. */
  hold: (chatId: number, taken: () => void) => TalkHold;
  /** Whether another page of the browser talks now. */
  elsewhere: () => boolean;
}

function lockOf(said: unknown): string | null {
  if (said === null || typeof said !== "object" || !("lock" in said) || typeof said.lock !== "string") return null;

  return LOCK_NAME.test(said.lock) ? said.lock : null;
}

/** `changed` is told whether any talk is on, as talks begin and end. */
export function liveTalks(browser: TalkBrowser, changed: (talking: boolean) => void): LiveTalks {
  const talks = new Set<string>();
  // The locks other pages hold.
  const others = new Set<string>();
  // What each hold of this document that is on does as a talk begins elsewhere, by its lock's name.
  const own = new Map<string, () => void>();
  const warn = (error: unknown): void => console.warn("live talk: its lock was not had:", error);

  function add(lock: string): void {
    talks.add(lock);
    changed(true);
  }

  function drop(lock: string): void {
    if (talks.delete(lock)) changed(talks.size > 0);
  }

  // Granted beside no exclusive holder, so the talk of `lock` is over.
  function whenOver(lock: string, over: () => void): void {
    void browser.locks?.request(lock, { mode: "shared" }, over).catch(warn);
  }

  function meet(lock: string): void {
    if (own.has(lock) || others.has(lock)) return;

    others.add(lock);
    whenOver(lock, () => others.delete(lock));
  }

  browser.hear((said) => {
    const lock = lockOf(said);

    if (lock === null) return;

    meet(lock);
    for (const taken of own.values()) taken();
  });

  // The talks that stood before this page did.
  void browser.locks?.query().then(({ held = [] }) => {
    for (const { name, mode } of held) if (name !== undefined && mode === "exclusive" && LOCK_NAME.test(name)) meet(name);
  }).catch(warn);

  return {
    hold(chatId, taken) {
      let lock: string | null = null;
      let release = (): void => {};

      return {
        on() {
          if (lock !== null) return;

          const name = `${CHANNEL}:${chatId}:${Math.random().toString(36).slice(2)}`;

          lock = name;
          own.set(name, taken);
          add(name);
          void browser.locks?.request(name, () => {
            if (lock !== name) return undefined;

            browser.say({ lock: name });

            return new Promise<void>((resolve) => (release = resolve));
          }).catch(warn);
        },
        off() {
          if (lock === null) return;

          own.delete(lock);
          drop(lock);
          lock = null;
          release();
          release = () => {};
        }
      };
    },
    elsewhere: () => [...others].some((lock) => !talks.has(lock))
  };
}

function thisBrowser(): TalkBrowser {
  const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(CHANNEL);

  return {
    locks: "locks" in navigator ? navigator.locks : null,
    say: (said) => channel?.postMessage(said),
    hear: (heard) => {
      if (channel !== null) channel.onmessage = (message: MessageEvent<unknown>) => heard(message.data);
    }
  };
}

let ofDocument: LiveTalks | null = null;

/** This document's talks. Asked for in the browser alone. */
export function useLiveTalks(): LiveTalks {
  if (ofDocument === null) {
    const talking = liveTalkingState();

    ofDocument = liveTalks(thisBrowser(), (on) => (talking.value = on));
  }

  return ofDocument;
}
