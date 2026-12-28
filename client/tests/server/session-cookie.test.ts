import { describe, expect, test } from "bun:test";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";

import { getRequestURL, H3Event } from "h3";

import { cookieSecure } from "../../apps/web/server/utils/session-life";

const globals: Record<string, unknown> = globalThis;

// The server's auto-import, which the console's server gives its utils and a test does not.
async function withRequestURL(run: () => Promise<void> | void): Promise<void> {
  const before = globals.getRequestURL;

  globals.getRequestURL = getRequestURL;

  try {
    await run();
  } finally {
    globals.getRequestURL = before;
  }
}

const request = (host: string, proto?: string) => {
  const req = new IncomingMessage(new Socket());

  req.headers = { host, ...(proto === undefined ? {} : { "x-forwarded-proto": proto }) };
  req.url = "/bmo/api/auth/login";

  return new H3Event(req, new ServerResponse(req));
};

// The session cookie is marked secure by the console's own address (docs/web.md, 「A login stands for one of two
// spans」): a plain-http console keeps its login, an https one never sends it in the clear.
describe("the session cookie's secure mark", () => {
  test("is off for a request over plain http and on otherwise", () => {
    expect(cookieSecure("http://127.0.0.1:3210/bmo/")).toBe(false);
    expect(cookieSecure(" HTTP://console.lan:3210/ ")).toBe(false);
    expect(cookieSecure("https://bmo.example.org/")).toBe(true);
    expect(cookieSecure("")).toBe(true);
  });
});

describe("a write of the session", () => {
  test("carries the secure mark of the request's own scheme beside the session's life", async () => {
    const { sessionWrite } = await import("../../apps/web/server/utils/session-life");
    await withRequestURL(() => {
      expect(sessionWrite(request("console.lan:3210"), false).cookie?.secure).toBe(false);
      expect(sessionWrite(request("bmo.example.org", "https"), true).cookie?.secure).toBe(true);
      expect(sessionWrite(request("bmo.example.org", "https"), true).cookie?.expires).toBeInstanceOf(Date);
    });
  });
});

describe("the clearing of the session cookie", () => {
  test("carries the same mark, so a plain-http browser takes it", async () => {
    const { clearSessionCookie } = await import("../../apps/web/server/utils/session-cookie");
    const before = globals.clearUserSession;
    const cleared: unknown[] = [];

    globals.clearUserSession = async (_event: unknown, config: unknown) => cleared.push(config);

    try {
      await withRequestURL(async () => {
        await clearSessionCookie(request("console.lan:3210"));
        await clearSessionCookie(request("bmo.example.org", "https"));
      });
    } finally {
      globals.clearUserSession = before;
    }

    expect(cleared).toEqual([{ cookie: { secure: false } }, { cookie: { secure: true } }]);
  });
});
