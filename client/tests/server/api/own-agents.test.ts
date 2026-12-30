import { describe, expect, test } from "bun:test";

import { globalsRestoredAfter } from "../../support/globals";
import { asked, routeOf } from "../../support/nitro";
import { answer, standIn } from "../../support/units";
import { wording } from "../../../apps/web/shared/wording";

// The change of a reader's own agent's settings as the console passes it to the agency (the agency's docs/api.md,
// 「own-agents」).

Object.assign(globalThis, await import("../../../apps/web/server/utils/own-agents"));

// The instructions as they stand, which an agent may change behind the page.
const stored: { all: string | null; agents: Record<string, string> } = { all: null, agents: {} };

// The maintainer switch as the reader's link holds it.
const maintained: { value?: unknown } = {};

const accounts = standIn("WEB_SERVER", (call) => {
  if (call.path.startsWith("/chain/kinds/agency.maintainer/")) {
    if (call.method === "PUT") maintained.value = call.body?.value;

    return answer({ ...maintained });
  }

  if (call.path === "/chain/kinds") return answer({ kinds: [{ key: "agency.personal-instructions.text", declaredBy: "unit-a" }] });

  Object.assign(stored, call.body?.value ?? { all: null, agents: {} });

  return answer({});
});

// An agent named by a refusal's code is refused with it.
const agency = standIn("AGENCY", (call) => {
  if (call.path === "/own-instructions/1") return answer({ allowed: { allowed: true }, ...stored });
  if (call.path === "/own-instructions/1/judge") return answer({ value: call.body });

  const agent = call.path.split("/").pop();

  return agent === "worker-u1" ? answer({}) : answer({ code: agent, error: "refused" }, 403);
});

const saveInstructions = await routeOf<unknown>(import("../../../apps/web/server/api/account/own-instructions.put"));
const change = await routeOf<unknown>(import("../../../apps/web/server/api/account/own-agents/[name].patch"));
const maintainer = await routeOf<unknown>(import("../../../apps/web/server/api/account/maintainer.get"));
const setMaintainer = await routeOf<unknown>(import("../../../apps/web/server/api/account/maintainer.put"));

const globals: Record<string, unknown> = globalThis;

globalsRestoredAfter(["signedInUser"]);
globals.signedInUser = async () => ({ id: 1, name: "tester", administrator: false });

const send = async (name: string, body: Record<string, unknown>) => await asked(change, { params: { name }, body });

describe("an own agent's change", () => {
  test("passes the settings on as given, a null and an empty text among them", async () => {
    const body = {
      prompt: null,
      providerPrompts: { "provider-a": "", "provider-b": "text", "provider-c": null },
      bundles: [],
      skills: null,
      followsAsker: null,
      mcpOff: ["extension-a"],
      sessions: "fresh",
      keepsCache: false,
      foldRatio: null
    };

    agency.asked.length = 0;
    expect((await send("worker-u1", body)).status).toBe(200);
    expect(agency.asked.map(({ method, path, body }) => ({ method, path, body }))).toEqual([{ method: "PATCH", path: "/own-agents/1/worker-u1", body }]);
  });

  test("sends nothing where a field has another shape, a good one beside it or not", async () => {
    const malformed = [{ prompt: 1 }, { providerPrompts: null }, { providerPrompts: { "provider-a": 1 } }, { bundles: "a" }, { sessions: null }, { keepsCache: null }, { foldRatio: "0.5" }, { mcpOff: [1] }];

    agency.asked.length = 0;
    for (const field of malformed) expect((await send("worker-u1", { enabled: true, ...field })).status).toBe(400);
    expect((await send("worker-u1", {})).status).toBe(400);
    expect(agency.asked).toEqual([]);
  });

  test("answers each refusal by its sentence", async () => {
    for (const [code, key] of [
      ["own-roles-withheld", "own_agents.error.prompts_withheld"],
      ["agent-extensions-withheld", "attachments.error.withheld"],
      ["road-choice-withheld", "own_agents.error.road_withheld"],
      ["declared-fixed", "own_agents.error.fixed"]
    ] as const) {
      expect(await send(code, { prompt: "text" })).toMatchObject({ status: 403, message: wording(key) });
    }
  });
});

describe("a save of the reader's own instructions", () => {
  test("keeps another text changed after the page was read", async () => {
    Object.assign(stored, { all: "Changed since.", agents: { "agent-a": "Old.", "agent-b": "Also changed since." } });
    accounts.asked.length = 0;

    expect((await asked(saveInstructions, { body: { agents: { "agent-a": "New." } } })).status).toBe(200);
    expect(stored).toEqual({ all: "Changed since.", agents: { "agent-a": "New.", "agent-b": "Also changed since." } });

    expect((await asked(saveInstructions, { body: { all: "Mine." } })).status).toBe(200);
    expect((await asked(saveInstructions, { body: { agents: { "agent-a": null } } })).status).toBe(200);
    expect(stored).toEqual({ all: "Mine.", agents: { "agent-b": "Also changed since." } });
  });
});

describe("the maintainer switch", () => {
  test("is off until set, and is written on the reader's own link alone", async () => {
    accounts.asked.length = 0;
    expect((await asked(maintainer, {})).answer).toEqual({ on: false });
    expect((await asked(setMaintainer, { body: { on: true, user: 2 } })).status).toBe(200);
    expect((await asked(maintainer, {})).answer).toEqual({ on: true });
    expect(accounts.asked.filter(({ method }) => method === "PUT").map(({ path, body }) => ({ path, body }))).toEqual([
      { path: "/chain/kinds/agency.maintainer/links/person%3A1/value", body: { value: true } }
    ]);
  });

  test("sends nothing for a word that is neither on nor off", async () => {
    accounts.asked.length = 0;
    for (const body of [{}, { on: null }, { on: "true" }, { on: 1 }]) expect((await asked(setMaintainer, { body })).status).toBe(400);
    expect(accounts.asked).toEqual([]);
  });
});
