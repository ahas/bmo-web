import { expect, test } from "bun:test";

import { dutyOf, streamRequest } from "../../../apps/web/server/utils/bundle-streams";
import { attachBundles, standAppsOff } from "../../../apps/web/server/utils/console-manifests";
import { manifestOf } from "../../support/console-manifest";
import { globalsRestoredAfter } from "../../support/globals";

// What the console's server follows a bundle's event stream for (docs/web.md, 「Notifications」 and 「Sidebar」): the
// kinds it rings where this server rings and the bundle gives words, and whether its events move the sidebar counts.

globalsRestoredAfter(["defineNitroPlugin"]);

const words = { mail: {} };
const counted = { sidebarUnread: { path: "/summary", field: "unreadCount" } };

test("a stream is followed for its notice kinds and for its sidebar count", () => {
  const duty = dutyOf(manifestOf("mail", { events: true, pushKinds: ["message.created"], ...counted }), words, true);

  expect(duty).toEqual({ rings: new Set(["message.created"]), counts: true });
});

test("a console that does not ring still follows a counted stream, for the count alone", () => {
  expect(dutyOf(manifestOf("mail", { events: true, pushKinds: ["message.created"], ...counted }), words, false)).toEqual({ rings: new Set(), counts: true });
  expect(dutyOf(manifestOf("mail", { events: true, pushKinds: ["message.created"], ...counted }), undefined, true)).toEqual({ rings: new Set(), counts: true });
});

test("a stream asked for neither, or a manifest that names no stream, is not followed", () => {
  expect(dutyOf(manifestOf("drive", { events: true }), words, true)).toBeNull();
  expect(dutyOf(manifestOf("mail", { events: true, pushKinds: ["message.created"] }), words, false)).toBeNull();
  expect(dutyOf(manifestOf("mail", { events: false, pushKinds: ["message.created"], ...counted }), words, true)).toBeNull();
});

test("a stream is read under the manifest's API prefix on the unit's credential alone", () => {
  const unit = { address: "http://unit.test", token: "unit-token" };
  const root = streamRequest(unit, manifestOf("mail", { events: true, apiPrefix: "/" }));
  const screen = streamRequest(unit, manifestOf("mail", { events: true, apiPrefix: "/screen" }));

  expect(root.url).toBe("http://unit.test/events");
  expect(screen.url).toBe("http://unit.test/screen/events");
  expect(screen.headers).toEqual({ Authorization: "Bearer unit-token", accept: "text/event-stream" });
  expect(Object.keys(screen.headers).map((name) => name.toLowerCase())).not.toContain("owner-role");
  expect(Object.keys(screen.headers).map((name) => name.toLowerCase())).not.toContain("owner-key");
});

test("switching an app off ends its open stream at once, and switching it on opens the stream again", async () => {
  let opened = Promise.withResolvers<void>();
  const ended = Promise.withResolvers<void>();
  const served = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 0,
    fetch() {
      const stream = new ReadableStream({ start: (controller) => controller.enqueue(new TextEncoder().encode(": open\n\n")), cancel: () => ended.resolve() });

      opened.resolve();

      return new Response(stream, { headers: { "content-type": "text/event-stream" } });
    }
  });
  const real = globalThis.setTimeout;
  let close = () => {};

  // The stream's first open waits for a unit still starting; here the unit stands already.
  globalThis.setTimeout = ((run: () => void) => real(run, 0)) as typeof setTimeout;
  Object.assign(globalThis, { defineNitroPlugin: (plugin: unknown) => plugin });

  try {
    const plugin = (await import("../../../apps/web/server/plugins/bundle-events")).default as unknown as (nitro: unknown) => void;

    attachBundles([]);
    plugin({ hooks: { hook: (_: string, run: () => void) => void (close = run) } });
    attachBundles([{ manifest: manifestOf("counted", { events: true, apiPrefix: "/", ...counted }), unit: { address: `http://127.0.0.1:${served.port}`, token: null }, words: {} }]);
    await opened.promise;

    opened = Promise.withResolvers<void>();
    standAppsOff(["counted"]);
    await ended.promise;

    standAppsOff([]);
    await opened.promise;
  } finally {
    close();
    globalThis.setTimeout = real;
    standAppsOff([]);
    attachBundles([]);
    await served.stop(true);
  }
});
