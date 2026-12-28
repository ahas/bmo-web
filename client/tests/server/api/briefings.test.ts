import { describe, expect, test } from "bun:test";

import { asked, readingIn, routeOf } from "../../support/nitro";
import { answer, standInSlot } from "../../support/units";

import type { Asked } from "../../support/units";

// The briefings an app playing them reads (docs/web.md, 「Access」): those of the reader's rooms alone, the missed
// ones at most a day back and without the lines of the reader's own live talk.

const ROOM = -32;
const OTHER = -200;
const DAY_MS = 86_400_000;

const row = (id: number, chatId: number, talkAccount: number | null = null) => ({
  id, chatId, messageId: null, title: null, kind: "speech", state: "done", durationMs: 900, plays: true, synthesisId: id, talkAccount, finishedAt: id * 10
});
const rows = new Map([row(1, ROOM), row(2, OTHER), row(3, ROOM, 1), row(4, ROOM, 2)].map((one) => [one.id, one]));

const voice = standInSlot("receiver/speech", ({ path }: Asked) => {
  const url = new URL(path, "http://engine");

  if (url.pathname === "/briefings") {
    const items = url.searchParams.has("after") ? [rows.get(3), rows.get(4)] : [rows.get(1), rows.get(2)];

    return answer({ items, more: !url.searchParams.has("after") });
  }

  if (url.pathname.endsWith("/sound")) return new Response("sound", { headers: { "content-type": "audio/ogg" } });

  const found = rows.get(Number(url.pathname.split("/")[2]));

  return found === undefined ? answer({ code: "not-found", error: "none" }, 404) : answer(found);
});

const missed = readingIn([ROOM], await routeOf<{ items: Record<string, unknown>[] }>(import("../../../apps/web/server/api/briefings/missed.get")));
const one = readingIn([ROOM], await routeOf<Record<string, unknown>>(import("../../../apps/web/server/api/briefings/[id]/index.get")));
const sound = readingIn([ROOM], await routeOf<Response>(import("../../../apps/web/server/api/briefings/[id]/sound.get")));

const sinceAsked = () => Number(new URL(voice.asked[0]!.path, "http://engine").searchParams.get("finishedAfter"));

describe("the missed briefings", () => {
  test("are every page's, in the engine's order, of the rooms read and without the reader's own talk", async () => {
    const { answer: told } = await asked(missed, {});

    expect(told?.items.map((item) => item.id)).toEqual([1, 4]);
    expect(told?.items[0]).toEqual({ id: 1, chatId: ROOM, messageId: null, title: null, kind: "speech", durationMs: 900, finishedAt: 10 });
    expect(voice.asked.at(-1)?.path).toEndWith("&after=2");
  });

  test("reach a day back at the most", async () => {
    for (const [query, from] of [[{ since: "5" }, () => Date.now() - DAY_MS], [{}, () => Date.now() - DAY_MS]] as const) {
      const before = from();

      voice.asked.length = 0;
      await asked(missed, { query });
      expect(sinceAsked()).toBeGreaterThanOrEqual(before);
      expect(sinceAsked()).toBeLessThanOrEqual(from());
    }

    const recent = Date.now() - 1_000;

    voice.asked.length = 0;
    await asked(missed, { query: { since: String(recent) } });
    expect(sinceAsked()).toBe(recent);
  });

  test("refuse a time that does not read", async () => {
    for (const since of ["", "-1", "1.5", "soon", ["1", "2"]]) expect((await asked(missed, { query: { since } })).status).toBe(400);
  });
});

describe("one briefing and its sound", () => {
  test("answer for a room read", async () => {
    expect((await asked(one, { params: { id: "1" } })).answer).toMatchObject({ id: 1, chatId: ROOM, state: "done" });
    expect((await asked(sound, { params: { id: "1" } })).status).toBe(200);
  });

  test("refuse another room's as one that does not stand, its sound not asked for", async () => {
    for (const route of [one, sound]) {
      voice.asked.length = 0;

      const unread = await asked(route as typeof one, { params: { id: "2" } });
      const absent = await asked(route as typeof one, { params: { id: "99" } });

      expect(unread.status).toBe(404);
      expect(unread).toEqual(absent);
      expect(voice.asked.map((call) => call.path)).toEqual(["/briefings/2", "/briefings/99"]);
    }
  });
});
