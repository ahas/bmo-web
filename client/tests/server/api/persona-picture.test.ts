import { expect, test } from "bun:test";

import { globalsRestoredAfter } from "../../support/globals";
import { asked, routeOf } from "../../support/nitro";
import { answer, standIn } from "../../support/units";

import { signedInUser } from "../../../apps/web/server/utils/accounts";

// A persona's picture as a supervisor's profile photo (docs/web.md, 「Profile photos」): set only by its own ask, on
// the one store the supervisor's name names, and only by a reader who may change that supervisor.

const globals: Record<string, unknown> = globalThis;

globalsRestoredAfter(["signedInUser", "requireUserSession"]);

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="#123456"/></svg>';
// The header of a 512 by 512 PNG, whose bytes read the same as text.
const SQUARE = "IHDR\u0000\u0000\u0002\u0000\u0000\u0000\u0002\u0000";

const service = standIn("WEB_SERVER", async (call) => {
  if (call.path === "/relations/check") {
    const ask = call.body as { subject: string; relation: string; object: string };

    return answer({ allowed: ask.subject === "user:1" && ask.relation === "admin" && ask.object === "platform:root" });
  }
  if (/^\/users\/\d+\/sections/.test(call.path)) return answer({ sections: [{ section: "supervisors", read: true, write: true }] });
  if (call.method === "PUT" && call.path === "/users/12/agent/picture") return new Response(null, { status: 204 });

  return answer({ code: "not-found", error: "no route" }, 404);
});

const agency = standIn("AGENCY", (call) => {
  const path = call.path.split("?")[0]!;

  if (path === "/supervisors") return answer({ items: ["aide", "u12"].map((name) => ({ name, ownerAccount: 12 })), more: false });
  if (path.endsWith("/choices/persona-picture")) return new Response(SVG, { headers: { "content-type": "image/svg+xml" } });
  if (path.endsWith("/choices")) return answer({ speech: "answering", persona: { original: null, chosen: "calm", installed: [] }, voice: { original: null, chosen: null, installed: [], own: [] } });

  return answer({ code: "no-route", error: "no route" }, 404);
});

const receiver = standIn("RECEIVER", () => new Response(null, { status: 204 }), { headers: true });

process.env.WEB_SERVER_TOKEN = "token";

const choose = await routeOf<unknown>(import("../../../apps/web/server/api/supervisors/[name]/choices.put"));
const wear = await routeOf<null>(import("../../../apps/web/server/api/supervisors/[name]/persona-picture.put"));

function signedInAs(id: number): void {
  globals.signedInUser = signedInUser;
  globals.requireUserSession = async () => ({ user: { id, name: `member-${id}` }, sid: `bmo.sid=member-${id}` });
  for (const unit of [service, agency, receiver]) unit.asked.length = 0;
}

const pictureWrites = () => ({
  own: service.asked.filter((one) => one.method === "PUT" && one.path.endsWith("/picture")),
  agent: receiver.asked.filter((one) => one.method === "PUT")
});

const put = (name: string) => asked(wear, { params: { name }, body: { item: "calm" } });

test("choosing a persona sets no picture", async () => {
  signedInAs(12);

  expect((await asked(choose, { params: { name: "aide" }, body: { persona: "calm" } })).status).toBe(200);
  expect(pictureWrites()).toEqual({ own: [], agent: [] });
});

test("a supervisor's picture goes to the receiver once, as the caller, drawn as a square PNG", async () => {
  signedInAs(12);

  expect((await put("aide")).status).toBe(200);

  const { own, agent } = pictureWrites();

  expect(own).toEqual([]);
  expect(agent.map((one) => one.path)).toEqual(["/avatars/agent/aide?account=12"]);
  expect(agent[0]!.headers?.["owner-key"]).toBe("12");
  expect(agent[0]!.raw).toContain(SQUARE);
});

test("the reader's own BMO takes it in its BMO profile alone", async () => {
  signedInAs(12);

  expect((await put("u12")).status).toBe(200);

  const { own, agent } = pictureWrites();

  expect(own.map((one) => one.path)).toEqual(["/users/12/agent/picture"]);
  expect(agent).toEqual([]);
});

test("another person's BMO is refused even the administrator, and a stranger reaches nothing", async () => {
  signedInAs(1);
  expect((await put("u12")).status).toBe(403);
  expect(pictureWrites()).toEqual({ own: [], agent: [] });

  signedInAs(2);
  expect((await put("aide")).status).toBe(404);
  expect(pictureWrites()).toEqual({ own: [], agent: [] });
  expect(agency.asked.filter((one) => one.path.includes("persona-picture"))).toEqual([]);
});
