import { describe, expect, test } from "bun:test";

import { fail } from "../../../apps/web/server/utils/fail";
import { wording } from "../../../apps/web/shared/wording";
import { asked, routeOf } from "../../support/nitro";
import { answer, standIn } from "../../support/units";

import type { AgentFunctionChoicesView, AgentFunctionView } from "../../../apps/web/shared/axes";

// The agent of each feature as the administration screen reads and changes it (docs/web.md, 「System and
// organisation」; the agency's docs/api.md, 「agent-functions」).

const held = { name: "picture-reader", role: "picture-reader", agent: null as string | null, provider: null, model: null, code: "unknown-agent", why: "no agent" };

const agency = standIn("AGENCY", (call) => {
  if (call.path === "/role-agents") return answer({ items: [{ name: "agent-a", declared: false }, { name: "declaration-a", declared: true }] });
  if (call.method !== "PUT") return answer({ functions: [held] });
  if (call.body?.agent === "agent-gone") return answer({ code: "unknown-agent", error: "no agent is named agent-gone" }, 422);

  return answer({ ...held, ...call.body, code: null, why: null });
});

const read = await routeOf<AgentFunctionChoicesView>(import("../../../apps/web/server/api/agent-functions.get"));
const change = await routeOf<AgentFunctionView>(import("../../../apps/web/server/api/agent-functions/[name].put"));
const params = { name: "picture-reader" };

describe("the agents by feature", () => {
  test("are read with every agent they may be given to, declarations and the agency's sentences left out", async () => {
    expect((await asked(read, {})).answer).toEqual({
      functions: [{ name: "picture-reader", agent: null, provider: null, model: null, code: "unknown-agent" }],
      agents: [{ name: "agent-a", label: null, provider: null, model: null }]
    });
  });

  test("give a feature the default, a named agent or none", async () => {
    for (const agent of [null, "agent-a", "off"]) {
      expect((await asked(change, { params, body: { agent } })).answer).toMatchObject({ agent });
      expect(agency.asked.at(-1)).toMatchObject({ method: "PUT", path: "/agent-functions/picture-reader", body: { agent } });
    }
  });

  test("say an agent the agency does not have", async () => {
    expect(await asked(change, { params, body: { agent: "agent-gone" } })).toMatchObject({ message: wording("agents.error.function_unknown_agent") });
  });

  test("refuse a choice of another shape before asking the agency", async () => {
    const before = agency.asked.length;

    for (const body of [{}, { agent: "" }, { agent: 3 }]) {
      expect(await asked(change, { params, body })).toMatchObject({ status: 400, message: wording("common.error.bad_action") });
    }

    expect(agency.asked.length).toBe(before);
  });

  test("are the administrator's alone", async () => {
    const globals: Record<string, unknown> = globalThis;
    const administrator = globals.requireAdministrator;
    const before = agency.asked.length;

    globals.requireAdministrator = async () => {
      throw fail(403, wording("common.error.administrator_only"));
    };

    try {
      expect(await asked(read, {})).toMatchObject({ status: 403 });
      expect(await asked(change, { params, body: { agent: null } })).toMatchObject({ status: 403 });
      expect(agency.asked.length).toBe(before);
    } finally {
      globals.requireAdministrator = administrator;
    }
  });
});
