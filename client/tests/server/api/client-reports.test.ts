import { afterEach, describe, expect, spyOn, test } from "bun:test";

import { asked, routeOf } from "../../support/nitro";

// What a browser reports of itself, as the console's log keeps it.

const handler = await routeOf<{ ok: true }>(import("../../../apps/web/server/api/client-reports.post"));
const warned = spyOn(console, "warn").mockImplementation(() => undefined);

afterEach(() => warned.mockClear());

describe("a report of lines the browser could not keep", () => {
  test("is one line of the log, its reason cut short", async () => {
    const reason = `DataCloneError: first\nsecond\r\n${"x".repeat(400)}`;

    expect((await asked(handler, { body: { kind: "outbox-unkept", doing: "save", chatId: -7, reason } })).status).toBe(200);
    expect(warned).toHaveBeenCalledTimes(1);

    const line = String(warned.mock.calls[0]![0]);

    expect(line).toContain("by tester: doing=save chatId=-7 reason=DataCloneError: first second x");
    expect(line).not.toMatch(/[\r\n]/);
    expect(line).not.toContain("x".repeat(200));
  });

  test("is refused where it names no known doing", async () => {
    expect((await asked(handler, { body: { kind: "outbox-unkept", doing: "move", chatId: -7, reason: "Error: no" } })).status).toBe(400);
    expect(warned).not.toHaveBeenCalled();
  });
});
