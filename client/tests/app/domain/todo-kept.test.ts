import { describe, expect, test } from "bun:test";

import { KEPT_BOARDS, todoKeptStore } from "../../../apps/web/app/domain/todo-kept";
import { NO_CONDITIONS } from "../../../apps/web/app/domain/todos";

import type { KeptRecord, KeptShelf } from "../../../apps/web/app/domain/kept-store";
import type { BoardQuestion, KeptBoard } from "../../../apps/web/app/domain/todo-kept";

// The browser's store as one map, which outlives the tabs that write it.
function shelf(records = new Map<string, KeptRecord>()): KeptShelf {
  return {
    get: async (key) => records.get(key),
    all: async () => [...records.values()],
    put: async (record) => void records.set(record.key, record),
    delete: async (keys) => keys.forEach((key) => records.delete(key))
  };
}

const whole: BoardQuestion = { queue: "", conditions: NO_CONDITIONS, query: "" };
const copy = (readAt: number) => ({ readAt }) as KeptBoard;

async function tab(on: KeptShelf, login: string, build = "build-b") {
  const store = todoKeptStore(on, build);

  await store.purge(login);

  return store;
}

describe("the TODO boards' saved copies", () => {
  test("are read by the same login, build, queue and conditions alone", async () => {
    const on = shelf();

    await (await tab(on, "user:1")).save("user:1", whole, copy(1));

    const again = await tab(on, "user:1");

    expect(await again.load("user:1", whole)).toEqual(copy(1));
    expect(await again.load("user:1", { ...whole, queue: "project-3" })).toBeNull();
    expect(await again.load("user:1", { ...whole, conditions: { ...NO_CONDITIONS, worker: "worker-b" } })).toBeNull();
    expect(await again.load("user:1", { ...whole, conditions: { ...NO_CONDITIONS, tags: "tag-a" } })).toBeNull();
    expect(await again.load("user:2", whole)).toBeNull();
    expect(await (await tab(on, "user:1", "build-c")).load("user:1", whole)).toBeNull();
  });

  test("never keep what a search found", async () => {
    const store = await tab(shelf(), "user:1");

    await store.save("user:1", { ...whole, query: "word" }, copy(1));

    expect(await store.load("user:1", whole)).toBeNull();
  });

  test("are gone as the login changes, and a save that comes late leaves nothing", async () => {
    const records = new Map<string, KeptRecord>();
    const store = await tab(shelf(records), "user:1");

    await store.save("user:1", whole, copy(1));
    const purged = store.purge("user:2");

    // At once, before the browser's store has answered.
    expect(await store.load("user:1", whole)).toBeNull();
    await store.save("user:1", whole, copy(2));
    await purged;

    expect(records.size).toBe(0);
    await store.purge("user:1");
    expect(await store.load("user:1", whole)).toBeNull();
  });

  test("are let go of by a refused read, and kept through any other failure", async () => {
    const records = new Map<string, KeptRecord>();
    const store = await tab(shelf(records), "user:1");

    await store.save("user:1", whole, copy(1));

    expect(store.readFailed("user:1", whole, new TypeError("no connection"))).toBe(false);
    expect(store.readFailed("user:1", whole, { statusCode: 502 })).toBe(false);
    expect(await store.load("user:1", whole)).toEqual(copy(1));
    expect(store.readFailed("user:1", whole, { statusCode: 403 })).toBe(true);
    expect(await store.load("user:1", whole)).toBeNull();
    expect(records.size).toBe(0);
  });

  test("take a hidden panel's board without losing the reader's place or going back", async () => {
    const records = new Map<string, KeptRecord>();
    const store = await tab(shelf(records), "user:1");
    const place = { id: "7", offset: -3 };

    await store.save("user:1", whole, { ...copy(2), place });
    store.holdUnread("user:1", whole, { ...copy(3), place: null });
    expect(await store.load("user:1", whole)).toEqual({ ...copy(3), place });

    store.holdUnread("user:1", whole, { ...copy(1), place: null });
    expect(await store.load("user:1", whole)).toEqual({ ...copy(3), place });
  });

  test("keep the boards saved last", async () => {
    const records = new Map<string, KeptRecord>();
    const store = await tab(shelf(records), "user:1");
    const queue = (at: number): BoardQuestion => ({ ...whole, queue: `project-${at}` });

    for (let at = 0; at <= KEPT_BOARDS; at += 1) {
      await store.save("user:1", queue(at), copy(at));
      await Bun.sleep(1);
    }

    expect(records.size).toBe(KEPT_BOARDS);
    expect(await store.load("user:1", queue(0))).toBeNull();
    expect(await store.load("user:1", queue(KEPT_BOARDS))).toEqual(copy(KEPT_BOARDS));
  });
});
