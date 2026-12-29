import { describe, expect, test } from "bun:test";

import { useWebSql } from "../../../apps/web/server/utils/db";
import { keptGuide } from "../../../apps/web/server/utils/guides";
import { globalsRestoredAfter } from "../../support/globals";
import { asked, routeOf } from "../../support/nitro";
import { answer, standIn } from "../../support/units";
import { scratchWebDatabase } from "../../support/web-database";

import type { GuideView } from "../../../apps/web/shared/guide";

// The first supervisor made from the start guide (docs/web.md, 「The start guide」): the administrator's alone, one
// however often it is asked, and members who have none are given theirs afterwards while the others are left alone.

await scratchWebDatabase();

const registered = new Map<string, number>([["u7", 7]]);
const DRAFT = { name: "Helper", provider: "claude-code", model: "model-a", persona: "own", personaText: "Speak briefly." };

await useWebSql().run(
  "INSERT INTO web_guides (user_id, flow, step, need, updated_at, draft) VALUES (1, 'platform', 'supervisor-persona', 'supplied', 0, $1::jsonb)",
  JSON.stringify(DRAFT)
);

const receiver = standIn("RECEIVER", (one) => {
  if (one.path === "/default-answerer") return answer({ supervisor: "agent-a" });
  if (one.method === "POST" && one.path === "/supervisors") {
    registered.set(String(one.body?.name), Number(one.body?.ownerAccount));

    return answer({ room: { id: 3, takenBack: false } }, 201);
  }

  return answer({ code: "not-found", error: "none" }, 404);
});

const agency = standIn("AGENCY", (one) => {
  const path = one.path.split("?")[0]!;
  const supervisors = [...registered].map(([name, ownerAccount]) => ({ name, ownerAccount, label: name, roads: [{ provider: "claude-code", model: "model-a" }], roadInUse: 0 }));

  if (path === "/supervisors") return answer({ items: supervisors, more: false });
  if (path === "/greeting-runs") return answer({ text: "Hello.", provider: "claude-code", model: "model-a" });
  if (path.startsWith("/supervisors/")) {
    const found = supervisors.find((supervisor) => path === `/supervisors/${supervisor.name}`);

    return found === undefined ? answer({ code: "not-found", error: "none" }, 404) : answer(found);
  }
  if (path === "/providers") return answer({ items: [{ name: "claude-code", enabled: true, gateway: false, registered: false }] });
  if (path === "/fallback") return answer({ accounts: [{ enabled: true, login: "standing", userId: null }] });
  if (path === "/gateway-members") return answer({ items: [] });

  return answer({});
});

standIn("WEB_SERVER", (one) => {
  if (one.path === "/users") return answer({ users: [1, 7, 8].map((user) => ({ user: String(user), name: `member-${user}`, fullName: "" })) });
  if (one.path.startsWith("/users/8")) return answer({ user: "8", name: "member-b", fullName: "", administrator: false, senders: [] });

  return answer({ code: "not-found", error: "none" }, 404);
});

const globals: Record<string, unknown> = globalThis;
let administrator = true;

globalsRestoredAfter(["requireAdministrator", "requireUserSession", "getCookie"]);
globals.requireAdministrator = async () => {
  if (!administrator) throw Object.assign(new Error("refused"), { statusCode: 403 });

  return { id: 1, name: "boss", administrator: true };
};
globals.requireUserSession = async () => ({ sid: "session-boss", user: { id: 1, name: "boss" } });
globals.getCookie = () => undefined;

const route = await routeOf<GuideView>(import("../../../apps/web/server/api/me/guide/supervisor.post"));
const greet = await routeOf<{ text: string }>(import("../../../apps/web/server/api/me/guide/greeting.post"));
const added = () => receiver.asked.filter((one) => one.method === "POST" && one.path === "/supervisors").map((one) => one.body);

describe("the start guide's making of the first supervisor", () => {
  test("is refused to a member", async () => {
    administrator = false;

    expect((await asked(route, {})).status).toBe(403);
    expect(added()).toEqual([]);
  });

  test("greets the administrator with the choices kept and registers nothing", async () => {
    administrator = false;
    expect((await asked(greet, {})).status).toBe(403);

    administrator = true;
    expect((await asked(greet, {})).answer).toEqual({ text: "Hello." });
    expect(agency.asked.filter((one) => one.path === "/greeting-runs").map((one) => one.body)).toEqual([
      { label: "Helper", provider: "claude-code", model: "model-a", persona: "Speak briefly.", language: expect.any(String) }
    ]);
    expect(added()).toEqual([]);
  });

  test("registers it once from the choices kept and gives the members without one theirs", async () => {
    administrator = true;

    const first = await asked(route, {});

    expect(first).toMatchObject({ status: 200 });
    // The administrator owns the first one and member 7 holds their own already, so member 8 alone is stood.
    while (added().length < 2) await Bun.sleep(5);
    await useWebSql().run("UPDATE web_guides SET finished_at = 1 WHERE user_id = 1");
    await asked(route, {});

    expect((await keptGuide(1))?.finished).toBe(true);
    expect(added().map((body) => [body?.name, body?.label, body?.persona, body?.ownerAccount])).toEqual([
      ["agent-a", "Helper", "Speak briefly.", 1],
      ["u8", expect.any(String), undefined, 8]
    ]);
    expect((await keptGuide(1))?.made).toBe(true);
  });
});
