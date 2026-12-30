import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { answering, scratchSettings } from "./support/scratch-console";

// What the scratch consoles share (docs/checks.md, 「A standing dev console」): the required settings, a caller's names
// standing over the defaults, and the wait that ends on a lasting error with what it said.

const folder = mkdtempSync(join(tmpdir(), "bmo-web-scratch-console-"));
const log = join(folder, "console.log");

writeFileSync(log, "first line\nTsconfig not found\n");

afterAll(() => rmSync(folder, { recursive: true, force: true }));

const stand = { databaseUrl: "postgres://db.test/a", serverPort: 1, token: "t", dataDir: "d", sessionPassword: "s", serverDir: "r" };

// Waits on a server answering each request with the next reply, the last one from then on.
async function waitOn(replies: (() => Response)[], errorsForMs = 2000): Promise<void> {
  let asked = 0;
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => replies[Math.min(asked++, replies.length - 1)]!() });

  try {
    await answering({ what: "the console", address: `http://127.0.0.1:${server.port}/`, seconds: 60, log, errorsForMs, everyMs: 5 });
  } finally {
    server.stop(true);
  }
}

describe("scratch settings", () => {
  test("a caller's name stands over the default", () => {
    const { server, console } = scratchSettings(stand, {
      BMO_WEB_SERVER_NAMES__CHAT_AGENT: "agent-b",
      NUXT_PUBLIC_CHAT_AGENT_NAME: "agent-b",
      NUXT_PUBLIC_CHAT_AGENT_LABEL: "Agent B"
    });

    expect(server.BMO_WEB_SERVER_NAMES__CHAT_AGENT).toBe("agent-b");
    expect(console).toMatchObject({ NUXT_PUBLIC_CHAT_AGENT_NAME: "agent-b", NUXT_PUBLIC_CHAT_AGENT_LABEL: "Agent B" });
  });

  test("a name left out or empty is filled", () => {
    const { server, console } = scratchSettings(stand, { NUXT_PUBLIC_CHAT_AGENT_LABEL: "" });

    expect(server.BMO_WEB_SERVER_NAMES__CHAT_AGENT).toBe("agent-a");
    expect(console).toMatchObject({ NUXT_PUBLIC_CHAT_AGENT_NAME: "agent-a", NUXT_PUBLIC_CHAT_AGENT_LABEL: "Agent A" });
  });
});

describe("the wait for a started process", () => {
  const failing = () => Response.json({ message: "a name is not set" }, { status: 500 });
  const starting = () => new Response(null, { status: 503 });
  const up = () => new Response("ok");

  test("a lasting error ends the wait with its message", async () => {
    await expect(waitOn([failing], 20)).rejects.toThrow(/answers 500[^]*a name is not set/);
  });

  test("an error that is not JSON ends the wait with the log's end", async () => {
    await expect(waitOn([() => new Response("<html></html>", { status: 500 })], 20)).rejects.toThrow("Tsconfig not found");
  });

  test("a process still starting is waited for", async () => {
    await waitOn([starting, starting, starting, up], 0);
  });

  test("a passing error is waited out", async () => {
    await waitOn([failing, up]);
  });
});
