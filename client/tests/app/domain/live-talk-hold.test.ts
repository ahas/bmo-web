import { describe, expect, test } from "bun:test";

import { liveTalks } from "../../../apps/web/app/domain/live-talk-hold";

import type { TalkBrowser } from "../../../apps/web/app/domain/live-talk-hold";

// A browser's live talks (docs/web.md, 「Live talk」), its locks and channel standing in.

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
  // `as`: the stand-in answers the two forms of `request` and the two fields of `query` a talk uses, not the
  // library's overloads.
  const locks = {
    query: async () => ({ held: [...running].map((name) => ({ name, mode: "exclusive" })), pending: [] }),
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
  } as TalkBrowser["locks"];

  function page() {
    const talking: boolean[] = [];
    let own: ((said: unknown) => void) | undefined;
    const talks = liveTalks({
      locks,
      say: (said) => {
        messages.push(said);
        for (const hear of hearers) if (hear !== own) hear(said);
      },
      hear: (heard) => {
        own = heard;
        hearers.push(heard);
      }
    }, (on) => talking.push(on));

    return { talks, talking: () => talking.at(-1) ?? false };
  }

  return { page, messages };
}

describe("a live talk held by a page", () => {
  test("is talking until its lock is let go", async () => {
    const { page } = browser();
    const talking = page();
    const hold = talking.talks.hold(1, () => {});

    hold.on();
    await settle();
    expect(talking.talking()).toBe(true);

    hold.off();
    await settle();
    expect(talking.talking()).toBe(false);
  });

  test("is told to no one where it ends before its lock is had", async () => {
    const { page, messages } = browser();
    const hold = page().talks.hold(1, () => {});

    hold.on();
    hold.off();
    await settle();

    expect(messages).toEqual([]);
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
