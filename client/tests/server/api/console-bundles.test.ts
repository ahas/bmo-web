import { afterAll, expect, test } from "bun:test";
import { createError, getQuery } from "h3";

import { AccountServiceDown } from "../../../apps/web/server/utils/account-service";
import { AppGate } from "../../../apps/web/server/utils/app-gate";
import { switchAppOff, switchAppOn } from "../../../apps/web/server/utils/apps-off";
import { attachedService, readManifests } from "../../../apps/web/server/utils/console-manifests";
import { fail } from "../../../apps/web/server/utils/fail";
import { manifestFields } from "../../support/console-manifest";
import { globalsRestoredAfter } from "../../support/globals";
import { standInHandler } from "../../support/route-handler";
import { scratchWebDatabase } from "../../support/web-database";

// The list of screens a signed-in reader is handed says which screens it may lack because their source did not
// answer (docs/web.md, 「Screens a unit brings」), and never names an app turned off for them; an app switched off for
// the deployment is left out of the list and named in a header of its own.

globalsRestoredAfter(["defineEventHandler", "useRuntimeConfig", "getUserSession", "signedInUser", "setResponseHeader", "getQuery", "createError", "fail"]);

await scratchWebDatabase();

let administrator = true;
const sent: string[] = [];
const offSent: string[] = [];

Object.assign(globalThis, {
  defineEventHandler: (handler: unknown) => handler,
  useRuntimeConfig: () => ({ app: { baseURL: "/" } }),
  getUserSession: async () => ({ user: {} }),
  signedInUser: async () => ({ name: "reader", id: 7, administrator }),
  setResponseHeader: (_: unknown, name: string, value: string) => {
    expect(["Screens-Unanswered", "Screens-Off"]).toContain(name);
    (name === "Screens-Off" ? offSent : sent).push(value);
  },
  getQuery,
  createError,
  fail
});

const route = standInHandler((await import("../../../apps/web/server/api/console-bundles.get")).default);

// Two units as services an attachment states, each down where the test says so, and the account service listing them.
const down = new Set<string>();

function unitServer(name: string) {
  return Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      if (down.has(name)) return new Response(null, { status: 503 });

      return Response.json(new URL(request.url).pathname === "/console/words" ? {} : manifestFields(name));
    }
  });
}

const units = ["unit-e", "unit-f"].map((name) => ({ name, served: unitServer(name) }));
let attached = units;
const accounts = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: () => Response.json({ attachments: attached.map(({ name, served }) => ({ service: name, address: `http://127.0.0.1:${served.port}`, name: {}, icon: "i", links: [] })) })
});
const address = `http://127.0.0.1:${accounts.port}`;
const environment = { WEB_SERVER_ADDRESS: address };

// Another file's tool host would otherwise be asked for the reader's own screens.
const socket = process.env.BMO_MCP_HOST_SOCKET;

delete process.env.BMO_MCP_HOST_SOCKET;

afterAll(async () => {
  attached = [];
  await readManifests(environment);
  await readManifests({});
  await Promise.all([accounts, ...units.map(({ served }) => served)].map((server) => server.stop(true)));
  if (socket !== undefined) process.env.BMO_MCP_HOST_SOCKET = socket;
});

// The reader's list, their apps resolved as `off` and `unanswered` say and every other on.
async function listed(off: string[] = [], unanswered: string[] = []) {
  const gate = new AppGate("7", {
    resolve: async (key) => {
      const app = key.split(".")[1]!;

      if (unanswered.includes(app)) throw new AccountServiceDown(address, "refused");

      return !off.includes(app);
    }
  });
  const logged = console.error;

  sent.length = 0;
  offSent.length = 0;
  console.error = () => {};

  try {
    const screens = await route({ context: { appGate: gate } });

    return { names: screens.map((screen) => screen.name), unanswered: sent[0]?.split(",").toSorted() };
  } finally {
    console.error = logged;
  }
}

test("the header names the screens whose unit or app setting did not answer, any screen while a unit has not answered, and no app turned off", async () => {
  // A unit down at its first ask has not answered, and its screen's name is not known.
  down.add("unit-e");
  await readManifests(environment);
  expect(await listed()).toEqual({ names: ["unit-f"], unanswered: ["*"] });

  down.clear();
  await readManifests(environment);
  expect(await listed()).toEqual({ names: ["unit-e", "unit-f"], unanswered: undefined });
  expect(await listed([], ["unit-f"])).toEqual({ names: ["unit-e"], unanswered: ["unit-f"] });

  down.add("unit-e");
  await readManifests(environment);
  expect(await listed()).toEqual({ names: ["unit-f"], unanswered: ["unit-e"] });
  expect(await listed(["unit-e"])).toEqual({ names: ["unit-f"], unanswered: undefined });
});

test("the header says `my-` where the reader's own screens could not be read", async () => {
  const agency = process.env.AGENCY_ADDRESS;

  process.env.AGENCY_ADDRESS = "http://127.0.0.1:1";
  process.env.BMO_MCP_HOST_SOCKET = "/nonexistent/host.sock";

  try {
    expect((await listed()).unanswered).toContain("my-");
  } finally {
    if (agency === undefined) delete process.env.AGENCY_ADDRESS;
    else process.env.AGENCY_ADDRESS = agency;
    delete process.env.BMO_MCP_HOST_SOCKET;
  }
});

test("an app switched off is left out of the list and named in the `Screens-Off` header, until it is switched on", async () => {
  down.clear();
  await readManifests(environment);
  await switchAppOff(attachedService("unit-f")!);

  try {
    expect(await listed()).toEqual({ names: ["unit-e"], unanswered: undefined });
    expect(offSent).toEqual(["unit-f"]);
  } finally {
    await switchAppOn("unit-f");
  }

  expect(await listed()).toEqual({ names: ["unit-e", "unit-f"], unanswered: undefined });
  expect(offSent).toEqual([]);
});

test("the `Screens-Off` header names only the screens the reader's role opens", async () => {
  await readManifests(environment);

  const bundle = attachedService("unit-f")!;

  await switchAppOff({ ...bundle, manifest: { ...bundle.manifest, role: "administrator" } });

  try {
    await listed();
    expect(offSent).toEqual(["unit-f"]);

    administrator = false;
    await listed();
    expect(offSent).toEqual([]);
  } finally {
    administrator = true;
    await switchAppOn("unit-f");
  }
});
