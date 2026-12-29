import { describe, expect, spyOn, test } from "bun:test";

import { wording } from "../../../apps/web/shared/wording";
import { asked, readingIn, routeOf } from "../../support/nitro";
import { answer, attachTo, standIn } from "../../support/units";

import type { MessageAct } from "../../../apps/web/shared/types";

// A device's speech restored as the reader's own words (docs/web.md, 「Live talk」).

// The speech service the talk is heard by, and whether the agent talks live at all.
let hearing: number | null = 4;
let liveOn = true;

const receiver = standIn("RECEIVER", (one) => {
  if (one.path === "/rooms/-7") return answer({ id: -7, privateOf: 1, sealed: false, senders: [] });
  if (one.path === "/rooms/-7/own-room") return answer({ supervisor: "agent-a" });
  if (one.path === "/rooms/-7/live-sounds/21/spoken") return answer({ messageId: 30, talk: "-7-1000", voice: 0 });
  if (one.path === "/rooms/-7/live-sounds/22/spoken") return answer({ messageId: 31, talk: "-7-1000", voice: null });
  if (one.path === "/rooms/-7/live-sounds/23/spoken") return answer({ code: "no-words", error: "No words." }, 422);

  return answer({ code: "not-found", error: "Not served here." }, 404);
}, { headers: true });

standIn("AGENCY", () => answer({ items: [{ name: "agent-a", ownerAccount: 1, voice: "voice-a", liveOn, liveHearing: hearing }], more: false }));
attachTo("receiver/speech", "voice", "http://127.0.0.1:1");

const sockets = await import("../../../apps/web/server/utils/live-socket");
const held = spyOn(sockets, "holdAsPerson");
const restore = readingIn([-7], await routeOf<MessageAct>(import("../../../apps/web/server/api/rooms/[chatId]/messages/[messageId]/spoken.put")));

const restored = (messageId: string, chatId = "-7") => asked(restore, { params: { chatId, messageId } });
const puts = () => receiver.asked.filter((one) => one.method === "PUT");

describe("restoring a device's speech", () => {
  test("asks the receiver as the reader, heard by the talk's service, and holds its voice a person's in that talk", async () => {
    receiver.asked.length = 0;
    held.mockClear();

    expect((await restored("21")).answer).toEqual({ messageId: "30" });
    expect(puts().map((one) => [one.path, one.body])).toEqual([["/rooms/-7/live-sounds/21/spoken", { account: 1, service: 4 }]]);
    expect(puts()[0]!.headers?.["owner-key"]).toBe("1");
    expect(held.mock.calls).toEqual([[-7, "-7-1000", 0]]);
  });

  test("names no service where none is chosen, and tells no voice where the sound has none", async () => {
    receiver.asked.length = 0;
    held.mockClear();
    hearing = null;

    expect((await restored("22")).answer).toEqual({ messageId: "31" });
    expect(puts()[0]!.body).toEqual({ account: 1 });
    expect(held).not.toHaveBeenCalled();
    hearing = 4;
  });

  test("says the receiver's refusal in the pack's words", async () => {
    expect(await restored("23")).toMatchObject({ status: 422, message: wording("room.error.restore_no_words") });
  });

  test("asks the receiver nothing for a room the reader may not change, or one with no live talk", async () => {
    receiver.asked.length = 0;

    expect((await restored("21", "-9")).status).not.toBe(200);
    liveOn = false;
    expect((await restored("21")).status).toBe(409);
    liveOn = true;
    expect(puts()).toEqual([]);
  });
});
