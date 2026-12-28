import { describe, expect, test } from "bun:test";
import { computed, ref, watch } from "vue";

import { noticeKeys, noticeScreen, readKeys, unreadCount, useNoticeReads } from "../../../apps/web/app/domain/notice-reads";

import { globalsRestoredAfter } from "../../support/globals";

import type { HeldItem } from "../../../apps/web/shared/types";

globalsRestoredAfter(["computed", "watch", "onMounted", "useState", "$fetch"]);

function held(id: number, outcome: "met" | null): HeldItem {
  return { id, title: `item-${id}`, reason: "", kind: null, waits: [{ item: 1, until: "done", outcome }] };
}

const questions = [{ id: 4 }, { id: 5 }];
const checks = [{ id: 8, title: "item-8", check: "look" }];

describe("the keys of the notices", () => {
  test("a held item still waiting has none, one that waits on a decision alone has one", () => {
    expect(noticeKeys([], [], [], [held(1, null)])).toEqual([]);
    expect(noticeKeys([{ key: "s:login:a:9" }], questions, checks, [held(2, "met")])).toEqual(["s:login:a:9", "q:4", "q:5", "c:8", "h:2"]);
  });
});

describe("the unread count", () => {
  const keys = noticeKeys([], questions, checks, []);

  test("is every notice before any is read", () => {
    expect(unreadCount(keys, [])).toBe(3);
  });

  test("is zero once all are read, and one for a question that comes after", () => {
    expect(unreadCount(keys, keys)).toBe(0);
    expect(unreadCount([...keys, "q:6"], keys)).toBe(1);
  });
});

describe("reading what the server kept", () => {
  test("keeps strings once each and nothing else, and a wrong shape is none", () => {
    expect(readKeys({ read: ["q:1", "q:1", 3, "", "c:2"] })).toEqual(["q:1", "c:2"]);
    expect(readKeys(null)).toEqual([]);
    expect(readKeys({ read: "q:1" })).toEqual([]);
  });
});

describe("the reads a place keeps", () => {
  test("are its own: read all in one leaves another's as they were", async () => {
    const kept: Record<string, unknown> = { "/api/tab-states/notice-reads-7": { read: ["q:1"] } };
    const state = new Map<string, unknown>();

    Object.assign(globalThis, {
      computed,
      watch,
      onMounted: (run: () => void) => run(),
      useState: (key: string, first: () => unknown) => {
        if (!state.has(key)) state.set(key, ref(first()));

        return state.get(key);
      },
      $fetch: async (url: string, options?: { method?: string; body?: { state: unknown } }) => {
        if (options?.method === "PUT") kept[url] = options.body?.state;

        return { state: kept[url] ?? null };
      }
    });

    const own = useNoticeReads();
    const lent = useNoticeReads(() => "7");

    await Bun.sleep(0);
    await own.readAll(["q:2", "c:3"]);

    expect(own.read.value).toEqual(["q:2", "c:3"]);
    expect(lent.read.value).toEqual(["q:1"]);
    expect(kept["/api/tab-states/notice-reads-7"]).toEqual({ read: ["q:1"] });
    expect(kept[`/api/tab-states/${noticeScreen("notice-reads", undefined)}`]).toEqual({ read: ["q:2", "c:3"] });
  });
});
