import { beforeEach, describe, expect, test } from "bun:test";

import { globalsRestoredAfter } from "../../support/globals";
import { asked, routeOf } from "../../support/nitro";
import { answer, standIn } from "../../support/units";

// The routes of how the voice briefing reads a message (docs/web.md, 「Settings」, the voice briefing section): each
// reaches the receiver for the signed-in login's own account and no other.

const MEMBER = 2;

const receiver = standIn("RECEIVER", (one) => answer({ reading: (one.body as { reading?: string } | undefined)?.reading ?? "summary" }));

const globals: Record<string, unknown> = globalThis;

globalsRestoredAfter(["signedInUser"]);
globals.signedInUser = async () => ({ id: MEMBER, name: "member", administrator: false });

const read = await routeOf(import("../../../apps/web/server/api/account/voice-briefing.get"));
const save = await routeOf(import("../../../apps/web/server/api/account/voice-briefing.put"));

beforeEach(() => {
  receiver.asked.length = 0;
});

describe("how the voice briefing reads a member's messages", () => {
  test("is read and written under the signed-in account alone", async () => {
    expect((await asked(read, {})).answer).toEqual({ reading: "summary" });
    expect((await asked(save, { body: { reading: "whole", account: 3 } })).answer).toEqual({ reading: "whole" });

    expect(receiver.asked.map((one) => [one.method, one.path, one.body])).toEqual([
      ["GET", `/accounts/${MEMBER}/voice-briefing`, null],
      ["PUT", `/accounts/${MEMBER}/voice-briefing`, { reading: "whole" }]
    ]);
  });

  test("refuses a value that is neither choice, asking the receiver nothing", async () => {
    expect((await asked(save, { body: { reading: "all" } })).status).toBe(400);
    expect(receiver.asked).toEqual([]);
  });
});
