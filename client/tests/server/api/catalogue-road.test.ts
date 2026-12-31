import { expect, test } from "bun:test";

import { globalsRestoredAfter } from "../../support/globals";
import { asked, routeOf } from "../../support/nitro";
import { answer, standIn } from "../../support/units";

// The road to the marketplace (docs/web.md, 「App catalogue」): the tool host is asked for the reader, and the agency
// only where the tool host says it does not serve the catalogue yet.

const globals: Record<string, unknown> = globalThis;

globalsRestoredAfter(["signedInUser", "requireAdministrator"]);

const indexes = { lists: [{ address: "https://lists.invalid/index.json", on: true }], blocked: ["someone"] };
const page = { items: [], total: 0, nextCursor: null, sources: [] };
const sha256 = "a".repeat(64);

let refusal: [number, string] | null = null;

const pocket = standIn("POCKET", (call) => {
  if (refusal !== null) return answer({ code: refusal[1], error: "no" }, refusal[0]);
  if (call.path === "/catalogue-lists") return answer(indexes);

  return answer(page);
}, { headers: true });

const agency = standIn("AGENCY", (call) => {
  if (call.path.includes("/pictures/")) return new Response("<svg/>", { headers: { "content-type": "image/svg+xml" } });
  if (call.path === "/settings") return answer({ catalogueIndexes: indexes });

  return answer(page);
}, { headers: true });

standIn("WEB_SERVER", (call) => answer(call.path === "/users/1/unit" ? { company: { id: 3 }, unit: { id: 3 } } : { allowed: false }));

process.env.WEB_SERVER_TOKEN = "token";

const search = await routeOf(import("../../../apps/web/server/api/account/app-catalogue/public.get"));
const picture = await routeOf<Response>(import("../../../apps/web/server/api/account/app-catalogue/public/pictures/[sha256].get"));
const read = await routeOf(import("../../../apps/web/server/api/organization/platform/plugin-indexes.get"));
const write = await routeOf(import("../../../apps/web/server/api/organization/platform/plugin-indexes.put"));

function ready(said: [number, string] | null): void {
  refusal = said;
  pocket.asked.length = 0;
  agency.asked.length = 0;
  globals.signedInUser = async () => ({ id: 1, name: "tester", administrator: false });
  globals.requireAdministrator = async () => ({ id: 1, name: "tester", administrator: true });
}

test("the tool host is asked in the reader's name and the agency not at all", async () => {
  ready(null);

  expect((await asked(search, { query: { q: "a" } })).status).toBe(200);
  expect(pocket.asked.map((call) => [call.path, call.headers?.["owner-key"]])).toEqual([["/catalogue/1/public?q=a", "1"]]);
  expect(agency.asked).toEqual([]);
});

test("a tool host that does not serve the catalogue yet leaves the ask to the agency, as before", async () => {
  const unserved: [number, string][] = [[404, "no-route"], [503, "no-receiver"]];

  for (const said of unserved) {
    ready(said);

    expect((await asked(search, { query: { q: "a" } })).status).toBe(200);
    expect(agency.asked.map((call) => [call.method, call.path, call.headers?.["owner-key"]])).toEqual([["GET", "/catalogue/1/public?q=a", undefined]]);
  }
});

test("a picture and the list setting fall back to the agency's own routes", async () => {
  ready([404, "no-route"]);

  const served = await asked(picture, { params: { sha256 } });

  expect(await served.answer!.text()).toBe("<svg/>");
  expect((await asked(read, {})).answer).toEqual(indexes);
  expect((await asked(write, { body: indexes })).answer).toEqual(indexes);
  expect(agency.asked.map((call) => [call.method, call.path, call.body])).toEqual([
    ["GET", `/catalogue/1/public/pictures/${sha256}`, null],
    ["GET", "/settings", null],
    ["PATCH", "/settings", { catalogueIndexes: indexes }]
  ]);
});

test("any other refusal is the tool host's answer, and nothing is asked of the agency", async () => {
  const answered: [number, string][] = [[409, "name-taken"], [404, "not-found"], [503, "access-unchecked"]];

  for (const said of answered) {
    ready(said);

    expect((await asked(search, {})).status).toBe(said[0]);
    expect((await asked(picture, { params: { sha256 } })).status).toBeGreaterThanOrEqual(400);
    expect(agency.asked).toEqual([]);
  }
});

test("a tool host that cannot be reached is not gone round", async () => {
  ready(null);

  const address = process.env.POCKET_ADDRESS;

  process.env.POCKET_ADDRESS = "http://127.0.0.1:9";

  try {
    expect((await asked(search, {})).status).toBe(503);
    expect(agency.asked).toEqual([]);
  } finally {
    process.env.POCKET_ADDRESS = address;
  }
});
