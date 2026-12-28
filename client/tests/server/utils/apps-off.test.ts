import { afterAll, expect, test } from "bun:test";

import { consoleApps, forgetAppsOff, offApps, readAppsOff, switchAppOff, switchAppOn } from "../../../apps/web/server/utils/apps-off";
import { attachBundles, attachedService, onBundlesRead, readManifests, serviceOff, standingBundles } from "../../../apps/web/server/utils/console-manifests";
import { useWebSql } from "../../../apps/web/server/utils/db";
import { manifestFields, manifestOf } from "../../support/console-manifest";
import { globalsRestoredAfter } from "../../support/globals";
import { scratchWebDatabase } from "../../support/web-database";

// The apps switched off for the whole deployment (docs/web.md, 「Screens a unit brings」) are kept in the console's
// table, so they stay off over a restart.

globalsRestoredAfter(["defineNitroPlugin", "useRuntimeConfig"]);
Object.assign(globalThis, { useRuntimeConfig: () => ({ public: { bmoUi: { translator: { service: "kept", path: "/translate" } } } }) });
await scratchWebDatabase();

const bundle = { manifest: manifestOf("kept", { role: "administrator" }), unit: { address: "http://unit.invalid", token: null }, words: { ko: { kept: { title: "a" } } } };

afterAll(() => {
  forgetAppsOff();
  attachBundles([]);
});

test("an app switched off is still off once what the console holds is read anew, and switching it on leaves no row", async () => {
  attachBundles([bundle]);
  await switchAppOff(bundle);
  await switchAppOff(bundle);
  expect(attachedService("kept")).toBeNull();

  forgetAppsOff();
  await readAppsOff();
  expect(serviceOff("kept")).toBe(true);
  expect(offApps()).toEqual([expect.objectContaining({ service: "kept", screen: "kept", role: "administrator", icon: bundle.manifest.icon })]);
  expect(Object.values(offApps()[0]!.titles)).toContain("a");

  await switchAppOn("kept");
  expect(attachedService("kept")).not.toBeNull();
  expect(await useWebSql().all("SELECT service FROM web_apps_off")).toEqual([]);
});

test("each app that can be switched off is told with what goes with it, a switched-off one even where its unit is silent", async () => {
  const unit = { address: "http://unit.invalid", token: null };
  const kept = {
    manifest: manifestOf("kept", { calls: [], shareReads: ["/api/shared/{token}"], panels: [{ place: "a-place", name: "a-panel", title: "kept.panel", icon: "i-material-symbols-circle" }] }),
    unit,
    words: { ko: { kept: { title: "a", panel: "b" } } }
  };
  const caller = { manifest: manifestOf("caller", { calls: ["kept"] }), unit, words: { ko: { caller: { title: "c" } } } };
  const unlisted = { manifest: manifestOf("unlisted", { entry: false }), unit, words: {} };
  const told = () => Object.fromEntries(consoleApps().map((app) => [app.service, app]));

  attachBundles([kept, caller, unlisted]);
  expect(Object.keys(told())).toEqual(["caller", "kept"]);
  expect(told().kept).toMatchObject({ on: true, names: { ko: "a" }, callers: [{ service: "caller", names: { ko: "c" } }], panels: [{ ko: "b" }], translator: true, shares: true });
  expect(told().caller).toMatchObject({ callers: [], panels: [], translator: false, shares: false });

  await switchAppOff(caller);
  expect(told().kept!.callers).toEqual([]);

  await switchAppOff(kept);
  attachBundles([]);
  expect(told().kept).toMatchObject({ on: false, names: { ko: "a" }, icon: kept.manifest.icon, translator: true });

  await switchAppOn("kept");
  await switchAppOn("caller");
});

test("no manifest is asked until the table is read, a switched-off app never stands, and a later failed read keeps the list", async () => {
  let asked = 0;
  const served = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      asked += 1;

      return Response.json(new URL(request.url).pathname === "/console/words" ? {} : manifestFields("gated"));
    }
  });
  const sql = useWebSql();
  const table = "CREATE TABLE web_apps_off (service text PRIMARY KEY, screen text, role text, titles text, icon text, off_at bigint)";
  const real = { timeout: globalThis.setTimeout, interval: globalThis.setInterval, error: console.error, brain: process.env.BRAIN_ADDRESS, accounts: process.env.WEB_SERVER_ADDRESS };
  const retries: (() => unknown)[] = [];
  const minutes: (() => void)[] = [];
  const logged: unknown[] = [];
  let failed = Promise.withResolvers<void>();
  let close = () => {};
  let unheard = () => {};

  // A stand-in timer takes none of the platform's overloads, hence the casts. The plugin's one-second and one-minute waits are held for the test to fire.
  globalThis.setTimeout = ((run: () => unknown, ms?: number) => (ms === 1_000 ? (retries.push(run), real.timeout(() => {}, 0)) : real.timeout(run, ms))) as typeof setTimeout;
  globalThis.setInterval = ((run: () => void) => (minutes.push(run), real.timeout(() => {}, 0))) as typeof setInterval;
  console.error = (...said: unknown[]) => {
    logged.push(said);
    failed.resolve();
  };
  process.env.BRAIN_ADDRESS = `http://127.0.0.1:${served.port}`;
  delete process.env.WEB_SERVER_ADDRESS;
  Object.assign(globalThis, { defineNitroPlugin: (plugin: unknown) => plugin });

  const retry = async () => {
    for (const run of retries.splice(0)) await run();
  };

  try {
    const plugin = (await import("../../../apps/web/server/plugins/console-manifests")).default as (nitro: object) => void;
    const heard: string[] = [];
    const read = Promise.withResolvers<void>();

    attachBundles([]);
    forgetAppsOff();
    await sql.run("DROP TABLE web_apps_off");
    unheard = onBundlesRead((bundles) => {
      heard.push(...bundles.map(({ manifest }) => manifest.name));
      if (standingBundles().some(({ manifest }) => manifest.name === "gated")) read.resolve();
    });
    plugin({ hooks: { hook: (_: string, run: () => void) => void (close = run) } });
    await failed.promise;
    await retry();
    await retry();
    expect(asked).toBe(0);
    expect(logged.length).toBe(1);

    await sql.run(table);
    await sql.run("INSERT INTO web_apps_off VALUES ('gated', 'gated', 'member', '{}', 'i', 1)");
    await retry();
    await read.promise;
    expect(heard).not.toContain("gated");
    expect(attachedService("gated")).toBeNull();

    failed = Promise.withResolvers<void>();
    await sql.run("DROP TABLE web_apps_off");
    for (const run of minutes) run();
    await failed.promise;
    expect(serviceOff("gated")).toBe(true);
    expect(attachedService("gated")).toBeNull();
  } finally {
    close();
    unheard();
    globalThis.setTimeout = real.timeout;
    globalThis.setInterval = real.interval;
    console.error = real.error;
    if (real.brain === undefined) delete process.env.BRAIN_ADDRESS;
    else process.env.BRAIN_ADDRESS = real.brain;
    if (real.accounts !== undefined) process.env.WEB_SERVER_ADDRESS = real.accounts;
    await readManifests({});
    await sql.run(table.replace("CREATE TABLE", "CREATE TABLE IF NOT EXISTS"));
    await served.stop(true);
  }
});
