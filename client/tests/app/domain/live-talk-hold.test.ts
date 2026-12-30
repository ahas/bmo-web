import { describe, expect, test } from "bun:test";

import { framedTalkOf, liveTalks } from "../../../apps/web/app/domain/live-talk-hold";

import type { LiveTalks, TalkBrowser } from "../../../apps/web/app/domain/live-talk-hold";

// A browser's live talks (docs/web.md, 「Live talk」), its locks, channel and framing window standing in.

const ORIGIN = "https://console.test";

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve();
};

function browser() {
  // What a request of each held lock waits for.
  const held = new Map<string, Promise<unknown>>();
  // The locks an exclusive holder has not let go.
  const running = new Set<string>();
  const hearers: ((said: unknown) => void)[] = [];
  const messages: unknown[] = [];
  // The stand-in answers the two forms of `request` a talk makes, not the library's overloads.
  const stands = {
    request(name: string, ...rest: unknown[]) {
      const granted = rest.at(-1) as () => unknown;
      const shared = rest.length > 1;
      const done = (shared ? (held.get(name) ?? Promise.resolve()) : Promise.resolve()).then(granted);

      if (!shared) {
        held.set(name, done);
        running.add(name);
        void done.then(() => running.delete(name));
      }

      return done;
    }
  };

  const query = async () => ({ held: [...held.keys()].filter((name) => running.has(name)).map((name) => ({ name, mode: "exclusive" })), pending: [] });

  // A page of the browser, framed by `framer` where one is given.
  function page(framer?: () => LiveTalks) {
    const talking: boolean[] = [];
    let own: ((said: unknown) => void) | undefined;
    const talks = liveTalks({
      // `as`: the query answers the two fields a talk reads.
      locks: { ...stands, query } as unknown as TalkBrowser["locks"],
      say: (said) => {
        messages.push(said);
        for (const hear of hearers) if (hear !== own) hear(said);
      },
      hear: (heard) => {
        own = heard;
        hearers.push(heard);
      },
      tellTop: (message) => {
        const lock = framer === undefined ? null : framedTalkOf(message, ORIGIN, ORIGIN);

        if (lock !== null) framer!().framed(lock);
      }
    }, (on) => talking.push(on));

    return { talks, talking: () => talking.at(-1) ?? false };
  }

  return { page, messages };
}

describe("a live talk held by a page", () => {
  test("in a frame makes the framing page talking until its lock is let go", async () => {
    const { page } = browser();
    const top = page();
    const frame = page(() => top.talks);
    const hold = frame.talks.hold(1, () => {});

    hold.on();
    await settle();
    expect([frame.talking(), top.talking()]).toEqual([true, true]);

    hold.off();
    await settle();
    expect([frame.talking(), top.talking()]).toEqual([false, false]);
  });

  test("of the framing page's own outlasts a frame's", async () => {
    const { page } = browser();
    const top = page();
    const frame = page(() => top.talks);
    const mine = top.talks.hold(2, () => {});
    const framed = frame.talks.hold(1, () => {});

    mine.on();
    framed.on();
    await settle();
    framed.off();
    await settle();

    expect(top.talking()).toBe(true);
  });

  test("is told to no one where it ends before its lock is had", async () => {
    const { page, messages } = browser();
    const top = page();
    const hold = page(() => top.talks).talks.hold(1, () => {});

    hold.on();
    hold.off();
    await settle();

    expect([messages, top.talking()]).toEqual([[], false]);
  });

  test("ends an earlier one on another page, whatever its room", async () => {
    const { page } = browser();
    const ended: string[] = [];
    const first = page().talks.hold(1, () => {
      ended.push("first");
      first.off();
    });

    first.on();
    await settle();
    page().talks.hold(2, () => ended.push("newest")).on();
    await settle();

    expect(ended).toEqual(["first"]);
  });
});

test("a page knows a talk of another one while it stands, one begun before the page did included", async () => {
  const { page } = browser();
  const talking = page();
  const earlier = page();
  const hold = talking.talks.hold(1, () => {});

  hold.on();
  await settle();

  const later = page();

  await settle();
  expect([talking.talks.elsewhere(), earlier.talks.elsewhere(), later.talks.elsewhere()]).toEqual([false, true, true]);

  hold.off();
  await settle();
  expect([earlier.talks.elsewhere(), later.talks.elsewhere()]).toEqual([false, false]);
});

test("a framed talk is taken from the console's own origin alone, naming a talk's lock", () => {
  const message = { kind: "bmo-live-talking", lock: "bmo-live-talk:-5:abc" };

  expect(framedTalkOf(message, ORIGIN, ORIGIN)).toBe("bmo-live-talk:-5:abc");
  expect(framedTalkOf(message, "https://elsewhere.test", ORIGIN)).toBeNull();
  expect(framedTalkOf({ ...message, lock: "another-lock" }, ORIGIN, ORIGIN)).toBeNull();
});
