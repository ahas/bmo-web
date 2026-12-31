import { expect, test } from "bun:test";

import { asked, readingIn, routeOf } from "../../support/nitro";
import { answer, standIn } from "../../support/units";

import type { TodoSpokenLine } from "../../../apps/web/shared/types";

// What was said aloud in an item's conversation (docs/web.md, the TODO modal): read by a reader of the room each line
// stands in and by nobody else, its message numbers kept whole, and nothing where the receiver cannot be asked.

const ITEM = `{"id":7,"labels":{"asked-messages":"-5:9007199254740993,12"},"roomId":-5,"scope":null,"conversation":[
  {"messageId":9007199254740993,"at":1000,"speakerName":"tester","text":"[sound]"},
  {"messageId":12,"at":2000,"speakerName":"tester","text":"[sound]"}]}`;

standIn("JOB", () => new Response(ITEM, { headers: { "content-type": "application/json" } }));

const line = (messageId: string, sentAt: number, roomId: number, words: string) =>
  `{"messageId":${messageId},"sentAt":${sentAt},"roomId":${roomId},"words":"${words}","heard":"${words}","settled":true,"seconds":2,"recording":0}`;
let away = false;
const receiver = standIn("RECEIVER", () =>
  away
    ? answer({ code: "failed", error: "down" }, 500)
    : new Response(`{"lines":[${line("9007199254740993", 1000, -5, "water the fern")},${line("12", 2000, -6, "feed the cat")}]}`, {
        headers: { "content-type": "application/json" }
      })
);
const handler = await routeOf<TodoSpokenLine[]>(import("../../../apps/web/server/api/todos/[id]/spoken.get"));

test("a reader is given the lines of the rooms they read alone, each message number whole", async () => {
  const read = await asked(readingIn([-5], handler), { params: { id: "7" } });

  expect(read.answer).toEqual([
    { index: 0, at: 1, roomId: -5, messageId: "9007199254740993", words: "water the fern", seconds: 2, recording: 0, settled: true }
  ]);
  // Sent on as a number, not as the digits' text.
  expect((receiver.asked.at(-1)?.body as { lines: { messageId: unknown }[] }).lines[0]!.messageId).toBe(Number("9007199254740993"));
  expect((await asked(readingIn([], handler), { params: { id: "7" } })).answer).toEqual([]);
});

test("a receiver that cannot be asked leaves the conversation as the item holds it", async () => {
  away = true;

  const read = await asked(readingIn([-5, -6], handler), { params: { id: "7" } });

  expect([read.status, read.answer]).toEqual([200, []]);
});
