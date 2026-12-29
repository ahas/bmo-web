import { describe, expect, test } from "bun:test";

import { wording } from "../../../apps/web/shared/wording";
import { globalsRestoredAfter } from "../../support/globals";
import { asked, routeOf } from "../../support/nitro";
import { answer, standIn } from "../../support/units";

import type { OverrunSettingsView } from "../../../apps/web/shared/overrun-settings";

// The overrun settings as the developer options tab reads and changes them (docs/web.md, 「System and organisation」;
// the agency's docs/api.md, 「settings」).

const kind = (name: string, minutes: number | null, repositories: Record<string, number> = {}) => ({ kind: name, defaultMinutes: 15, minutes, repositories });
const held: Record<string, unknown> = { overrunWatch: false, overrunLimits: [kind("build", 20), kind("test", null, { "repo-a": 30 })] };

// Minutes below 1 are refused as the agency refuses them, naming the field.
const agency = standIn("AGENCY", (call) => {
  if (call.path !== "/settings") return answer({ code: "not-found", error: "no route" }, 404);
  if (call.method === "PATCH") {
    const limits = call.body?.overrunLimits as { kind: string; minutes: number | null; repositories: Record<string, number> }[] | undefined;

    if (limits?.some((limit) => limit.minutes === 0)) return answer({ code: "bad-request", error: "refused", field: "overrunLimits" }, 400);
    if (limits) held.overrunLimits = limits.map((limit) => ({ ...limit, defaultMinutes: 15 }));
    if (call.body?.overrunWatch !== undefined) held.overrunWatch = call.body.overrunWatch;
  }

  return answer(held);
});

const read = await routeOf<OverrunSettingsView>(import("../../../apps/web/server/api/overrun-settings.get"));
const change = await routeOf<OverrunSettingsView>(import("../../../apps/web/server/api/overrun-settings.put"));
const globals: Record<string, unknown> = globalThis;

globalsRestoredAfter(["requireAdministrator"]);

describe("the overrun settings", () => {
  test("refuse anyone but the administrator, reading and writing, before the agency is asked", async () => {
    const administrator = globals.requireAdministrator;

    globals.requireAdministrator = async () => {
      throw Object.assign(new Error(wording("common.error.administrator_only")), { statusCode: 403 });
    };

    try {
      expect((await asked(read, {})).status).toBe(403);
      expect((await asked(change, { body: { watch: true } })).status).toBe(403);
      expect(agency.asked).toEqual([]);
    } finally {
      globals.requireAdministrator = administrator;
    }
  });

  test("turn the switch, and write one figure into the list the agency holds, the others kept", async () => {
    expect((await asked(change, { body: { watch: true } })).answer).toMatchObject({ watch: true });

    await asked(change, { body: { kind: "test", repository: "repo-b", minutes: 45 } });
    await asked(change, { body: { kind: "test", repository: "repo-a", minutes: null } });
    await asked(change, { body: { kind: "build", repository: null, minutes: null } });

    expect((await asked(read, {})).answer).toEqual({ watch: true, kinds: [kind("build", null), kind("test", null, { "repo-b": 45 })] });
  });

  test("say the agency's refusal by the pack's sentence, and refuse a body naming no change", async () => {
    const refused = await asked(change, { body: { kind: "build", repository: null, minutes: 0 } });

    expect(refused.status).toBe(400);
    expect(refused.message).toBe(wording("agents.error.overrun_minutes_refused"));

    const before = agency.asked.length;

    for (const body of [{}, { watch: "true" }, { kind: "build", minutes: 5 }]) expect((await asked(change, { body })).status).toBe(400);
    expect(agency.asked.length).toBe(before);
  });
});
