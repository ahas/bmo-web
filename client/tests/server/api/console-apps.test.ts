import { afterAll, expect, test } from "bun:test";

import { forgetAppsOff } from "../../../apps/web/server/utils/apps-off";
import { attachBundles, attachedService } from "../../../apps/web/server/utils/console-manifests";
import { useWebSql } from "../../../apps/web/server/utils/db";
import { wording } from "../../../apps/web/shared/wording";
import { manifestOf } from "../../support/console-manifest";
import { globalsRestoredAfter } from "../../support/globals";
import { asked, routeOf } from "../../support/nitro";
import { scratchWebDatabase } from "../../support/web-database";

import type { ConsoleApps } from "../../../apps/web/shared/console-apps";

// The console apps the administrator switches off for the whole deployment (docs/web.md, 「Screens a unit brings」).

const globals: Record<string, unknown> = globalThis;

globalsRestoredAfter(["requireAdministrator", "useRuntimeConfig"]);
await scratchWebDatabase();

globals.useRuntimeConfig = () => ({ public: {} });

const list = await routeOf(import("../../../apps/web/server/api/organization/platform/console-apps.get"));
const change = await routeOf(import("../../../apps/web/server/api/organization/platform/console-apps/[service].put"));

const bundle = { manifest: manifestOf("kept"), unit: { address: "http://unit.invalid", token: null }, words: {} };
const rows = async () => await useWebSql().all("SELECT service FROM web_apps_off");
const put = async (service: string, on: unknown) => (await asked(change, { params: { service }, body: { on } })).status;
const states = async () => ((await asked(list, {})).answer as ConsoleApps).apps.map((app) => [app.service, app.on]);

afterAll(() => {
  forgetAppsOff();
  attachBundles([]);
});

test("anyone but the administrator is refused and nothing is switched", async () => {
  attachBundles([bundle]);
  globals.requireAdministrator = async () => {
    throw Object.assign(new Error(wording("common.error.administrator_only")), { statusCode: 403 });
  };

  expect((await asked(list, {})).status).toBe(403);
  expect(await put("kept", false)).toBe(403);
  expect(await rows()).toEqual([]);
  expect(attachedService("kept")).not.toBeNull();
});

test("the administrator switches an app off and on, a silent one by its row", async () => {
  globals.requireAdministrator = async () => ({ administrator: true });
  attachBundles([bundle]);

  expect(await put("kept", "off")).toBe(400);
  expect(await put("unknown", false)).toBe(404);
  expect(await put("kept", true)).toBe(200);

  expect(await put("kept", false)).toBe(200);
  expect(await put("kept", false)).toBe(200);
  expect(await rows()).toEqual([{ service: "kept" }]);
  expect(attachedService("kept")).toBeNull();
  expect(await states()).toEqual([["kept", false]]);

  attachBundles([]);
  expect(await put("kept", false)).toBe(200);
  expect(await put("kept", true)).toBe(200);
  expect(await rows()).toEqual([]);
});
