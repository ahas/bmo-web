import { describe, expect, test } from "bun:test";

import "../../support/nitro";
import { globalsRestoredAfter } from "../../support/globals";

import { answer, standInSlot } from "../../support/units";

const ROOM = -32;

const globals: Record<string, unknown> = globalThis;

globalsRestoredAfter(["requireChatId"]);
globals.requireChatId = () => ROOM;

const row = (id: number, state: string, soundAt: number | null) => ({ id, chatId: ROOM, messageId: null, kind: "speech", state, soundAt, synthesisId: id, plays: true });
const voice = standInSlot("receiver/speech", () => answer({ items: [row(3, "waiting", null), row(2, "speaking", 20), row(1, "done", 10)], more: false }));

const { default: handler } = await import("../../../apps/web/server/api/rooms/[chatId]/live-lines.get");
const route: (event: never) => Promise<unknown> = handler;
// The route reads the event's context alone, which no whole H3 event is built for here.
const read = (rooms: number[]) => route({ context: { readableRooms: new Set(rooms) } } as never);

describe("a room's spoken lines", () => {
  test("are answered oldest first, each as the event of where it stands", async () => {
    expect(await read([ROOM])).toMatchObject([
      { phase: "ended", voice: { id: 1 } },
      { phase: "sounding", voice: { id: 2 } },
      { phase: "created", voice: { id: 3 } }
    ]);
    expect(voice.asked[0]!.path).toBe(`/briefings?chatId=${ROOM}&kind=speech&limit=20`);
  });

  test("are refused to who may not read the room, the voice engine not asked", async () => {
    const before = voice.asked.length;

    await expect(read([])).rejects.toMatchObject({ statusCode: 404 });
    expect(voice.asked).toHaveLength(before);
  });
});
