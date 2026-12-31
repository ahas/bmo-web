import { expect, test } from "bun:test";

import { globalsRestoredAfter } from "../../support/globals";
import { asked, routeOf } from "../../support/nitro";
import { answer, standIn } from "../../support/units";

// A plugin's picture as the console serves it (docs/web.md, 「App catalogue」): the headers that keep an SVG opened by
// its own address from running anything, and no picture for a login with no user.

const globals: Record<string, unknown> = globalThis;

globalsRestoredAfter(["signedInUser"]);

const calls: string[] = [];
const sha256 = "a".repeat(64);

standIn("POCKET", (call) => {
  calls.push(call.path);

  return new Response("<svg/>", { headers: { "content-type": "image/svg+xml" } });
});

standIn("WEB_SERVER", () => answer({ company: { id: 3 }, unit: { id: 3 } }));

process.env.WEB_SERVER_TOKEN = "token";

const shared = await routeOf<Response>(import("../../../apps/web/server/api/account/app-catalogue/[id]/pictures/[sha256].get"));
const listed = await routeOf<Response>(import("../../../apps/web/server/api/account/app-catalogue/public/pictures/[sha256].get"));

test("an SVG goes out as kept, under headers that run nothing", async () => {
  globals.signedInUser = async () => ({ id: 1, name: "tester", administrator: false });
  calls.length = 0;

  const served = (await asked(shared, { params: { id: "2-plugin-a", sha256 }, query: { w: "32" } })).answer!;

  expect(calls).toEqual([`/catalogue/1/apps/2-plugin-a/pictures/${sha256}`]);
  expect(await served.text()).toBe("<svg/>");
  expect(Object.fromEntries(served.headers)).toMatchObject({
    "content-type": "image/svg+xml",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    "cache-control": "private, max-age=31536000, immutable"
  });
});

test("a login with no user, or a hash that is none, reaches no picture", async () => {
  globals.signedInUser = async () => ({ id: null, name: "tester", administrator: false });
  calls.length = 0;

  expect((await asked(listed, { params: { sha256 } })).status).toBe(404);
  expect((await asked(listed, { params: { sha256: "../settings" } })).status).toBe(400);
  expect(calls).toEqual([]);
});
