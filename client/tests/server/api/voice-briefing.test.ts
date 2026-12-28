import { describe, expect, test } from "bun:test";

import { asked, routeOf } from "../../support/nitro";
import { answer, standIn } from "../../support/units";

// The voice briefing's switches (docs/web.md, 「Access」): every signed-in account reads them.

standIn("RECEIVER", () => answer({ on: true, autoplay: false, devicesOffAt: 1_756_800_000_000 }));

const globals: Record<string, unknown> = globalThis;
const read = await routeOf<unknown>(import("../../../apps/web/server/api/voice-briefing.get"));

describe("the voice briefing's switches", () => {
  test("are read whole by an account that administers nothing", async () => {
    const administrator = globals.requireAdministrator;

    globals.requireAdministrator = async () => {
      throw Object.assign(new Error("Not Found"), { statusCode: 404 });
    };

    try {
      expect((await asked(read, {})).answer).toEqual({ on: true, autoplay: false, devicesOffAt: 1_756_800_000_000 });
    } finally {
      globals.requireAdministrator = administrator;
    }
  });
});
