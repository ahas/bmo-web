import { describe, expect, test } from "bun:test";

import "../../support/nitro";
import { globalsRestoredAfter } from "../../support/globals";

import { answer, standIn } from "../../support/units";

const ROOM = -32;

const globals: Record<string, unknown> = globalThis;

globalsRestoredAfter(["requireUserSession", "requireChatId", "requireMessageId"]);
globals.requireUserSession = async () => undefined;
globals.requireChatId = () => ROOM;
globals.requireMessageId = () => "7";

const marks = [{ text: "Hello", start_ms: 0, end_ms: 400 }];
let status = 200;
const receiver = standIn("RECEIVER", () => (status === 200 ? answer({ marks }) : answer({ error: "no", code: "upstream-failed" }, status)));

const { default: handler } = await import("../../../apps/web/server/api/rooms/[chatId]/messages/[messageId]/word-times.get");
const route: (event: never) => Promise<unknown> = handler;
const read = (rooms: number[]) => route({ context: { readableRooms: new Set(rooms) } } as never);

describe("a spoken message's word times", () => {
  test("are the receiver's for whoever reads the room", async () => {
    expect(await read([ROOM])).toEqual({ marks });
    expect(receiver.asked.at(-1)!.path).toBe(`/rooms/${ROOM}/messages/7/word-times`);
  });

  test("are refused to who may not read the room, the receiver not asked", async () => {
    const before = receiver.asked.length;

    await expect(read([])).rejects.toMatchObject({ statusCode: 404 });
    expect(receiver.asked).toHaveLength(before);
  });

  test("are none where the receiver fails or serves no such route", async () => {
    for (status of [404, 502]) expect(await read([ROOM])).toEqual({ marks: null });
  });
});
