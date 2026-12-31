import { expect, test } from "bun:test";

import { globalsRestoredAfter } from "../../support/globals";
import { asked, routeOf } from "../../support/nitro";
import { answer, standIn } from "../../support/units";

// The road to the marketplace (docs/web.md, 「App catalogue」): the tool host is asked for the reader, and its answer
// stands.

const globals: Record<string, unknown> = globalThis;

globalsRestoredAfter(["signedInUser"]);

const page = { items: [], total: 0, nextCursor: null, sources: [] };
const sha256 = "a".repeat(64);

let refusal: [number, string] | null = null;

const pocket = standIn("POCKET", (call) => {
  if (refusal !== null) return answer({ code: refusal[1], error: "no" }, refusal[0]);
  return answer(page);
}, { headers: true });

standIn("WEB_SERVER", (call) => answer(call.path === "/users/1/unit" ? { company: { id: 3 }, unit: { id: 3 } } : { allowed: false }));

process.env.WEB_SERVER_TOKEN = "token";

const search = await routeOf(import("../../../apps/web/server/api/account/app-catalogue/public.get"));
const picture = await routeOf<Response>(import("../../../apps/web/server/api/account/app-catalogue/public/pictures/[sha256].get"));

function ready(said: [number, string] | null): void {
  refusal = said;
  pocket.asked.length = 0;
  globals.signedInUser = async () => ({ id: 1, name: "tester", administrator: false });
}

test("the tool host is asked in the reader's name", async () => {
  ready(null);

  expect((await asked(search, { query: { q: "a" } })).status).toBe(200);
  expect(pocket.asked.map((call) => [call.path, call.headers?.["owner-key"]])).toEqual([["/catalogue/1/public?q=a", "1"]]);
});

test("the tool host's refusal is the console's answer", async () => {
  const answered: [number, string][] = [[409, "name-taken"], [404, "not-found"], [503, "no-receiver"]];

  for (const said of answered) {
    ready(said);

    expect((await asked(search, {})).status).toBe(said[0]);
    expect((await asked(picture, { params: { sha256 } })).status).toBeGreaterThanOrEqual(400);
  }
});

test("a tool host that cannot be reached is said as such", async () => {
  ready(null);

  const address = process.env.POCKET_ADDRESS;

  process.env.POCKET_ADDRESS = "http://127.0.0.1:9";

  try {
    expect((await asked(search, {})).status).toBe(503);
  } finally {
    process.env.POCKET_ADDRESS = address;
  }
});
