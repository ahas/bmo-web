import { beforeEach, describe, expect, test } from "bun:test";

import { useWebSql } from "../../../../apps/web/server/utils/db";
import { initialLayout, LIST_MOST } from "../../../../apps/web/shared/sidebar-layout";
import { globalsRestoredAfter } from "../../../support/globals";
import { asked, routeOf } from "../../../support/nitro";
import { scratchWebDatabase } from "../../../support/web-database";

import type { SidebarLayout } from "../../../../apps/web/shared/sidebar-layout";

// How an account arranged its sidebar, read and changed by that account alone (docs/accounts.md, 「A person's sidebar
// arrangement」).

await scratchWebDatabase();

const accountA = { name: "account-a", id: 1 };
const accountB = { name: "account-b", id: null };
const globals: Record<string, unknown> = globalThis;
let signed: { name: string; id: number | null } | null = accountA;

globalsRestoredAfter(["signedInUser"]);
globals.signedInUser = async () => {
  if (signed === null) throw Object.assign(new Error("Unauthorized"), { statusCode: 401 });

  return signed;
};

const get = await routeOf<SidebarLayout>(import("../../../../apps/web/server/api/sidebar-layout.get"));
const patch = await routeOf<SidebarLayout>(import("../../../../apps/web/server/api/sidebar-layout.patch"));

const read = async () => (await asked(get, {})) as { status: number; answer: SidebarLayout | null };
const change = async (body: unknown) => (await asked(patch, { body })) as { status: number; answer: SidebarLayout | null };
const hide = (app: string) => ({ kind: "hide-app", app, hidden: true });

beforeEach(async () => {
  await useWebSql().run("DELETE FROM web_sidebar_layouts");
  signed = accountA;
});

describe("an account's sidebar arrangement", () => {
  test("is read and changed as the signed-in account's alone", async () => {
    await change(hide("/db"));
    signed = accountB;
    expect((await read()).answer).toEqual(initialLayout());
    await change(hide("/documents"));
    signed = accountA;
    expect((await read()).answer!.hiddenApps).toEqual(["/db"]);
    signed = null;
    expect([(await read()).status, (await change(hide("/db"))).status]).toEqual([401, 401]);
  });

  test("keeps both of two changes made at once", async () => {
    await Promise.all([change(hide("/db")), change(hide("/documents"))]);
    expect((await read()).answer!.hiddenApps.toSorted()).toEqual(["/db", "/documents"]);
  });

  test("is left as it was by a change that states none, names what is gone or passes a ceiling", async () => {
    await change(hide("/db"));

    const many = Array.from({ length: LIST_MOST + 1 }, (_, at) => at);

    expect((await change({ kind: "other" })).status).toBe(400);
    expect((await change({ kind: "group-room", room: -1, group: "gone" })).status).toBe(400);
    expect((await change({ kind: "add-group", id: "one", name: null, colour: null, rooms: many })).status).toBe(413);
    expect((await read()).answer).toEqual({ ...initialLayout(), hiddenApps: ["/db"] });
  });

  test("is brought back to the first one by a reset", async () => {
    await change(hide("/db"));
    expect((await change({ kind: "reset" })).answer).toEqual(initialLayout());
    expect((await read()).answer).toEqual(initialLayout());
  });
});
