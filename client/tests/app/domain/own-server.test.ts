import { afterAll, beforeEach, describe, expect, test } from "bun:test";

import { globalsRestoredAfter } from "../../support/globals";
import { findOwnServer, forgetOwnServer, keepOwnServer, keptOwnServer, registerTalkLinks, takeMoveCode, talkLinksRegistered } from "../../../apps/web/app/domain/own-server";
import { talkLinkIn } from "../../../apps/web/shared/talk-link";

// The browser's half of joining a talk from one's own server, with the network and the browser stood in.

const held = new Map<string, string>();
const asked: { address: string; init: RequestInit }[] = [];
const registered: string[][] = [];
let answers: (address: string, init: RequestInit) => Response = () => new Response("");

const realFetch = globalThis.fetch;

globalsRestoredAfter(["window", "navigator", "useRuntimeConfig"]);
Object.defineProperty(globalThis, "navigator", { configurable: true, writable: true, value: { registerProtocolHandler: (...given: string[]) => registered.push(given) } });
Object.assign(globalThis, {
  useRuntimeConfig: () => ({ app: { baseURL: "/bmo/" } }),
  window: {
    isSecureContext: true,
    location: { origin: "https://console.example.test" },
    localStorage: {
      getItem: (key: string) => held.get(key) ?? null,
      setItem: (key: string, value: string) => held.set(key, value),
      removeItem: (key: string) => held.delete(key)
    }
  }
});
globalThis.fetch = (async (address: string, init: RequestInit) => {
  asked.push({ address, init });

  return answers(address, init);
}) as typeof fetch;
afterAll(() => {
  globalThis.fetch = realFetch;
});
beforeEach(() => {
  asked.length = 0;
  held.clear();
});

// A server whose readiness stands at one base, every other address answering as a console's missing page.
const standsAt = (base: string, connection: string) => (address: string) =>
  address === `${base}api/talk-ready` ? Response.json({ connection }) : new Response("missing", { status: 404 });

describe("finding one's own server", () => {
  test("is ready at the first base that says it joins, asked with no credential", async () => {
    answers = standsAt("https://console.example.test/bmo/", "on");

    expect(await findOwnServer("console.example.test")).toEqual({ state: "ready", base: "https://console.example.test/bmo/" });
    expect(asked.map(({ address }) => address)).toEqual(["https://console.example.test/api/talk-ready", "https://console.example.test/bmo/api/talk-ready"]);
    expect(asked.every(({ init }) => init.credentials === "omit")).toBe(true);
    expect(held.size).toBe(0);
  });

  test("takes the path typed before the ones above it", async () => {
    answers = () => Response.json({ connection: "on" });

    expect(await findOwnServer("console.example.test/a")).toEqual({ state: "ready", base: "https://console.example.test/a/" });
  });

  test("says a connection off or down as the server says it", async () => {
    for (const connection of ["off", "down"] as const) {
      answers = standsAt("https://console.example.test/bmo/", connection);

      expect(await findOwnServer("console.example.test")).toEqual({ state: connection });
    }
  });

  test("is old where the server is reached and gives no answer to read, unreached where it is not", async () => {
    answers = (_, init) => {
      if (init.mode !== "no-cors") throw new TypeError("blocked");

      return new Response(null);
    };
    expect(await findOwnServer("console.example.test")).toEqual({ state: "old" });

    answers = () => {
      throw new TypeError("no route");
    };
    expect(await findOwnServer("console.example.test")).toEqual({ state: "unreached", base: "https://console.example.test/bmo/" });
    expect(await findOwnServer("console.example.test/a")).toEqual({ state: "unreached", base: "https://console.example.test/a/" });
  });

  test("asks nothing for words that are no address", async () => {
    expect(await findOwnServer("javascript:alert(1)")).toEqual({ state: "invalid" });
    expect(asked).toEqual([]);
  });
});

describe("the code a talk link gives", () => {
  const link = talkLinkIn(`https://talk.example.test/bmo/talk/${"5a".repeat(32)}`)!;

  test("is asked with no body, no header, no credential and no referrer", async () => {
    answers = () => Response.json({ code: "code-a" });

    expect(await takeMoveCode(link)).toEqual({ state: "taken", code: "code-a" });

    const { address, init } = asked[0]!;

    expect(address).toBe(`https://talk.example.test/bmo/api/talk-links/${link.token}/moves`);
    expect({ method: init.method, body: init.body, headers: init.headers, credentials: init.credentials, referrerPolicy: init.referrerPolicy }).toEqual({
      method: "POST",
      body: undefined,
      headers: undefined,
      credentials: "omit",
      referrerPolicy: "no-referrer"
    });
  });

  test("is refused in the server's words, and unreadable where nothing can be read", async () => {
    answers = () => Response.json({ message: "refused-a" }, { status: 409 });
    expect(await takeMoveCode(link)).toEqual({ state: "refused", sentence: "refused-a" });

    answers = () => new Response("<!doctype html>", { status: 404 });
    expect(await takeMoveCode(link)).toEqual({ state: "unreadable" });
  });

  test("is unanswered where the server fails, whatever it says, or cannot be reached", async () => {
    answers = () => Response.json({ message: "failing-a" }, { status: 503 });
    expect(await takeMoveCode(link)).toEqual({ state: "unanswered" });

    for (const failure of [new TypeError("no route"), new DOMException("no answer", "TimeoutError")]) {
      answers = () => {
        throw failure;
      };
      expect(await takeMoveCode(link)).toEqual({ state: "unanswered" });
    }
  });
});

describe("what the browser keeps", () => {
  test("is the address once kept, until forgotten", () => {
    expect(keptOwnServer()).toBeNull();
    keepOwnServer("https://console.example.test/bmo/");
    expect(keptOwnServer()).toBe("https://console.example.test/bmo/");
    forgetOwnServer();
    expect(keptOwnServer()).toBeNull();
  });

  test("is never an address the page could not go to", () => {
    held.set("bmo-own-server", "javascript:alert(1)");

    expect(keptOwnServer()).toBeNull();
  });

  test("marks talk links as asked for once the browser was asked to open them here", () => {
    expect(talkLinksRegistered()).toBe(false);
    registerTalkLinks();

    expect(registered).toEqual([["web+bmotalk", "https://console.example.test/bmo/talk/move?link=%s"]]);
    expect(talkLinksRegistered()).toBe(true);
  });
});
