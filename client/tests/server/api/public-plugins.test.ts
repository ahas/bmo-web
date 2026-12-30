import { expect, test } from "bun:test";

import { globalsRestoredAfter } from "../../support/globals";
import { asked, routeOf } from "../../support/nitro";
import { answer, standIn } from "../../support/units";

import { wording } from "../../../apps/web/shared/wording";

// A repository install and the public plugin lists (docs/web.md, 「App catalogue」): what reaches the agency, how its
// refusals are said, and that the lists a deployment reads are the administrator's alone.

const globals: Record<string, unknown> = globalThis;

globalsRestoredAfter(["signedInUser", "requireAdministrator"]);

const calls: { method: string; path: string; body: unknown }[] = [];
const indexes = { lists: [{ address: "https://lists.invalid/index.json", on: true }], blocked: ["someone"] };

standIn("AGENCY", (call) => {
  calls.push({ method: call.method, path: call.path, body: call.body });

  if (call.path.startsWith("/catalogue/1/github/install")) return answer({ code: "repository-moved", error: "it moved" }, 409);
  if (call.path.startsWith("/catalogue/1/github/preview")) return answer({ code: "picture-too-large", error: "picture-too-large: icon.png is over 512 KiB" }, 422);
  if (call.path.startsWith("/catalogue/1/public")) return answer({ items: [], total: 0, nextCursor: null, sources: [] });
  if (call.path === "/settings") return answer({ catalogueIndexes: indexes, other: 1 });

  return answer({ code: "not-found", error: "no such route" }, 404);
});

standIn("WEB_SERVER", (call) => answer(call.path === "/users/1/unit" ? { company: { id: 3 }, unit: { id: 3 } } : { allowed: false }));

process.env.WEB_SERVER_TOKEN = "token";

const install = await routeOf(import("../../../apps/web/server/api/account/app-catalogue/github/install.post"));
const preview = await routeOf(import("../../../apps/web/server/api/account/app-catalogue/github/preview.post"));
const search = await routeOf(import("../../../apps/web/server/api/account/app-catalogue/public.get"));
const read = await routeOf(import("../../../apps/web/server/api/organization/platform/plugin-indexes.get"));
const write = await routeOf(import("../../../apps/web/server/api/organization/platform/plugin-indexes.put"));

test("an install names the commit shown, and a moved repository is said as one", async () => {
  globals.signedInUser = async () => ({ id: 1, name: "tester", administrator: false });
  calls.length = 0;

  const refused = await asked(install, { body: { url: "https://github.com/owner/plugin", commit: "abc123" } });

  expect(calls.map((call) => call.body)).toEqual([{ url: "https://github.com/owner/plugin", commit: "abc123" }]);
  expect([refused.status, refused.message]).toEqual([409, wording("app_catalogue.error.repository_moved")]);
});

test("a search hands the agency what it was asked and nothing else", async () => {
  calls.length = 0;

  expect((await asked(search, { query: { contents: "persona", sort: "popular", q: "", other: "x" } })).status).toBe(200);
  expect(calls.map((call) => call.path)).toEqual(["/catalogue/1/public?contents=persona&sort=popular"]);
});

test("anyone but the administrator neither reads nor writes the lists", async () => {
  globals.requireAdministrator = async () => {
    throw Object.assign(new Error(wording("common.error.administrator_only")), { statusCode: 403 });
  };
  calls.length = 0;

  expect((await asked(read, {})).status).toBe(403);
  expect((await asked(write, { body: indexes })).status).toBe(403);
  expect(calls).toEqual([]);
});

test("the administrator writes both lists whole, never the null that returns the agency's defaults", async () => {
  globals.requireAdministrator = async () => ({ administrator: true });
  calls.length = 0;

  expect((await asked(write, { body: null })).status).toBe(400);
  expect(calls).toEqual([]);
  expect((await asked(write, { body: indexes })).answer).toEqual(indexes);
  expect(calls.map((call) => [call.method, call.body])).toEqual([["PATCH", { catalogueIndexes: indexes }]]);
});

test("a picture the agency refuses is said by its own sentence", async () => {
  globals.signedInUser = async () => ({ id: 1, name: "tester", administrator: false });

  const refused = await asked(preview, { body: { url: "https://github.com/owner/plugin" } });

  expect([refused.status, refused.message]).toEqual([422, wording("app_catalogue.error.picture_too_large")]);
});
