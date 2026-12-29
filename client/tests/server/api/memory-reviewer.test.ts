import { describe, expect, test } from "bun:test";

import { fail } from "../../../apps/web/server/utils/fail";
import { wording } from "../../../apps/web/shared/wording";
import { asked, routeOf } from "../../support/nitro";
import { answer, standIn } from "../../support/units";

import type { MemoryReviewerChoicesView, MemoryReviewerView } from "../../../apps/web/shared/axes";

// The reviewer of memories as the administration screen reads and changes it (docs/web.md, 「System and
// organisation」; the brain's docs/boundary-api.md, 「The reviewer」).

const held: MemoryReviewerView = { on: true, agent: null, resting: null };

const brain = standIn("ORG_BRAIN", (call) => {
  if (call.path !== "/reviewer") return answer({ code: "not-found", error: "no route" }, 404);
  if (call.method === "PUT") Object.assign(held, call.body, { resting: null });

  return answer(held);
});

standIn("AGENCY", () =>
  answer({
    items: [
      { name: "agent-a", label: "Agent A", declared: false, provider: "provider-a", model: "model-a" },
      { name: "agent-b", declared: false },
      { name: "declaration-a", declared: true }
    ]
  })
);

const read = await routeOf<MemoryReviewerChoicesView>(import("../../../apps/web/server/api/memory-reviewer.get"));
const change = await routeOf<MemoryReviewerView>(import("../../../apps/web/server/api/memory-reviewer.put"));

describe("the memory reviewer", () => {
  test("is read with every agent it may be given to, declarations left out", async () => {
    Object.assign(held, { on: true, agent: "agent-a", resting: "agent-off" });

    expect((await asked(read, {})).answer).toEqual({
      on: true,
      agent: "agent-a",
      resting: "agent-off",
      agents: [
        { name: "agent-a", label: "Agent A", provider: "provider-a", model: "model-a" },
        { name: "agent-b", label: null, provider: null, model: null }
      ]
    });
  });

  test("is given to the default agent, to a named one, or turned off", async () => {
    for (const body of [{ on: true, agent: null }, { on: true, agent: "agent-a" }, { on: false, agent: null }]) {
      expect((await asked(change, { body })).answer).toEqual({ ...body, resting: null });
      expect(brain.asked.at(-1)).toMatchObject({ method: "PUT", path: "/reviewer", body });
    }
  });

  test("refuses a choice of another shape before asking the brain", async () => {
    const before = brain.asked.length;

    for (const body of [{ agent: "agent-a" }, { on: "yes", agent: null }, { on: true }, { on: true, agent: "" }]) {
      expect(await asked(change, { body })).toMatchObject({ status: 400, message: wording("common.error.bad_action") });
    }

    expect(brain.asked.length).toBe(before);
  });

  test("is the administrator's alone", async () => {
    const globals: Record<string, unknown> = globalThis;
    const administrator = globals.requireAdministrator;
    const before = brain.asked.length;

    globals.requireAdministrator = async () => {
      throw fail(403, wording("common.error.administrator_only"));
    };

    try {
      expect(await asked(read, {})).toMatchObject({ status: 403 });
      expect(await asked(change, { body: { on: false, agent: null } })).toMatchObject({ status: 403 });
      expect(brain.asked.length).toBe(before);
    } finally {
      globals.requireAdministrator = administrator;
    }
  });
});
