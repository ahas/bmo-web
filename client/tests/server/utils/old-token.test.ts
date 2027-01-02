import { afterAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { globalsRestoredAfter } from "../../support/globals";
import { scratchDir } from "../../support/scratch";
import { answer, standIn } from "../../support/units";

import { consoleKeyFile, forgetConsoleKeys } from "../../../apps/web/server/utils/console-key";
import { fail } from "../../../apps/web/server/utils/fail";
import { REPLAY_LIMIT_BYTES, bodyToReplay, forgetRetryNotes, openUpstream } from "../../../apps/web/server/utils/old-token";
import { roadFetch, travel } from "../../../apps/web/server/utils/road";
import { unitBytes, unitFetch } from "../../../apps/web/server/utils/units";

// What Nitro would import into the module by itself.
const globals = globalThis as Record<string, unknown>;

globalsRestoredAfter(["createError", "fail"]);
globals.createError = (options: { statusCode: number; message: string }) => Object.assign(new Error(options.message), options);
globals.fail = fail;

// The console's key stands in a file under the data root; every unit below is a keyed one, called under it first.
const root = scratchDir("bmo-old-token-");
const KEY = "console-key-secret";
const OLD = "old-token-secret";
const heldRoot = process.env.BMO_DATA_DIR;

process.env.BMO_DATA_DIR = root;
mkdirSync(dirname(consoleKeyFile({ BMO_DATA_DIR: root })), { recursive: true });
writeFileSync(consoleKeyFile({ BMO_DATA_DIR: root }), `${KEY}\n`);

// The settings the tests move: each unit's old token is set or taken away as a test needs.
const touched = ["AGENCY", "JOB", "GATE", "BRAIN", "RECEIVER", "ORG_BRAIN"];
const heldTokens = touched.map((name) => [name, process.env[`${name}_TOKEN`]] as const);

afterAll(() => {
  for (const [name, value] of heldTokens) {
    if (value === undefined) delete process.env[`${name}_TOKEN`];
    else process.env[`${name}_TOKEN`] = value;
  }

  if (heldRoot === undefined) delete process.env.BMO_DATA_DIR;
  else process.env.BMO_DATA_DIR = heldRoot;
  forgetConsoleKeys();
});

function oldTokenIs(name: string, token: string | null): void {
  if (token === null) delete process.env[`${name}_TOKEN`];
  else process.env[`${name}_TOKEN`] = token;
}

const bearerOf = (asked: { headers?: Record<string, string> }): string | undefined => asked.headers?.authorization?.replace(/^Bearer /, "");

// A unit on its old release knows only the old token and refuses any other bearer; a unit on its new one knows the key.
const oldRelease = (status: number) => (asked: { headers?: Record<string, string> }) => (bearerOf(asked) === OLD ? answer({ ok: true }) : answer({ error: "unknown bearer" }, status));
const newRelease = (asked: { headers?: Record<string, string> }) => (bearerOf(asked) === KEY ? answer({ ok: true }) : answer({ error: "unknown bearer" }, 401));
const refusingAll = (status: number) => () => answer({ error: "no" }, status);

const agency = standIn("AGENCY", oldRelease(401), { headers: true });
const job = standIn("JOB", oldRelease(403), { headers: true });
const gate = standIn("GATE", newRelease, { headers: true });
const brain = standIn("BRAIN", refusingAll(403), { headers: true });
const receiver = standIn("RECEIVER", refusingAll(401), { headers: true });
const taking = standIn("ORG_BRAIN", () => new Response("{}", { status: 403, headers: { "key-taken": "1" } }), { headers: true });
const unlisted = standIn("UNLISTED", refusingAll(401), { headers: true });

const bearers = (unit: { asked: { headers?: Record<string, string> }[] }): (string | undefined)[] => unit.asked.map(bearerOf);

beforeEach(() => {
  forgetConsoleKeys();
  forgetRetryNotes();

  for (const unit of [agency, job, gate, brain, receiver, taking, unlisted]) unit.asked.length = 0;

  for (const name of touched) oldTokenIs(name, OLD);
});

describe("a call under the key to a unit still on its old release", () => {
  test("a 401 under the key is repeated once under the old token, and the second answer is the answer", async () => {
    expect(await unitFetch<unknown>("AGENCY", "/agents")).toEqual({ ok: true });
    expect(bearers(agency)).toEqual([KEY, OLD]);
  });

  test("a 403 under the key is repeated once under the old token", async () => {
    expect(await unitFetch<unknown>("JOB", "/items")).toEqual({ ok: true });
    expect(bearers(job)).toEqual([KEY, OLD]);
  });

  test("a call whose body is a string is sent again with the same body, method and path", async () => {
    await roadFetch(`${agency.address}/agents/a`, { method: "POST", body: JSON.stringify({ name: "x" }), headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" } });

    expect(agency.asked.map((one) => [one.method, one.path, one.body])).toEqual([
      ["POST", "/agents/a", { name: "x" }],
      ["POST", "/agents/a", { name: "x" }]
    ]);
  });

  test("bytes handed on whole are asked again the same way", async () => {
    const response = await unitBytes("AGENCY", "/files/one");

    expect(response.status).toBe(200);
    expect(bearers(agency)).toEqual([KEY, OLD]);
  });

  test("a request object, as the vendored clients make it, is sent again with its body", async () => {
    const response = await roadFetch(new Request(`${agency.address}/agents`, { method: "POST", body: JSON.stringify({ n: 1 }), headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" } }));

    expect(response.status).toBe(200);
    expect(agency.asked.map((one) => [bearerOf(one), one.body])).toEqual([[KEY, { n: 1 }], [OLD, { n: 1 }]]);
  });

  test("an event stream is asked again at connect time", async () => {
    const response = await roadFetch(`${agency.address}/events`, { headers: { authorization: `Bearer ${KEY}`, accept: "text/event-stream" } });

    expect(response.status).toBe(200);
    expect(bearers(agency)).toEqual([KEY, OLD]);
  });

  test("a body that is a stream is sent once: it cannot be sent twice", async () => {
    const body = new ReadableStream<Uint8Array>({ start: (controller) => { controller.enqueue(new TextEncoder().encode("{}")); controller.close(); } });
    const response = await roadFetch(`${agency.address}/agents`, { method: "POST", body, duplex: "half", headers: { authorization: `Bearer ${KEY}` } } as RequestInit);

    expect(response.status).toBe(401);
    expect(bearers(agency)).toEqual([KEY]);
  });

  test("each call's shape is told once, with no id, query or credential", async () => {
    const warned = spyOn(console, "warn").mockImplementation(() => undefined);

    try {
      await unitFetch("AGENCY", "/agents");
      await unitFetch("AGENCY", "/agents");
      await unitFetch("AGENCY", `/agents/7?key=${KEY}`);

      expect(warned.mock.calls.map(([line]) => line)).toEqual([
        "agency refused the key with 401 for GET /agents, retried under the old token",
        "agency refused the key with 401 for GET /agents/*, retried under the old token"
      ]);
    } finally {
      warned.mockRestore();
    }
  });

  test("a 403 from a unit that says it took the key is the person's, asked once", async () => {
    await unitFetch("ORG_BRAIN", "/memories").catch(() => undefined);

    expect(bearers(taking)).toEqual([KEY]);
  });
});

describe("a relayed body", () => {
  const stream = () => new ReadableStream<Uint8Array>({ start: (controller) => { controller.enqueue(new TextEncoder().encode("{\"n\":2}")); controller.close(); } });
  const keyed = () => new Headers({ authorization: `Bearer ${KEY}` });

  test("a body of declared length that an old token may need again is held and sent twice", async () => {
    const body = await bodyToReplay(`${agency.address}/agents`, keyed(), stream(), "7");

    expect(body).toBeInstanceOf(Uint8Array);

    await roadFetch(`${agency.address}/agents`, { method: "POST", body: body as BodyInit, headers: keyed() });

    expect(agency.asked.map((one) => [bearerOf(one), one.body])).toEqual([[KEY, { n: 2 }], [OLD, { n: 2 }]]);
  });

  test("a body of no declared length, a body past the bound and a call that cannot be retried stream on", async () => {
    expect(await bodyToReplay(`${agency.address}/agents`, keyed(), stream(), undefined)).toBeInstanceOf(ReadableStream);
    expect(await bodyToReplay(`${agency.address}/agents`, keyed(), stream(), String(REPLAY_LIMIT_BYTES + 1))).toBeInstanceOf(ReadableStream);
    expect(await bodyToReplay(`${unlisted.address}/servers`, keyed(), stream(), "7")).toBeInstanceOf(ReadableStream);
  });
});

describe("a call under the key to a unit on its new release", () => {
  test("it is made once, and the old token is never sent", async () => {
    expect(await unitFetch<unknown>("GATE", "/judgements")).toEqual({ ok: true });
    expect(bearers(gate)).toEqual([KEY]);
  });
});

describe("a call both credentials are refused on", () => {
  test("the refusal stands after the old token, and there is no third try", async () => {
    const error = await unitFetch("BRAIN", "/memories").catch((thrown: Error) => thrown);

    expect((error as { cause?: { status?: number } }).cause?.status).toBe(403);
    expect(bearers(brain)).toEqual([KEY, OLD]);
  });

  test("a unit with no old token is asked once and its refusal stands", async () => {
    oldTokenIs("RECEIVER", null);

    const error = await unitFetch("RECEIVER", "/rooms").catch((thrown: Error) => thrown);

    expect((error as { cause?: { status?: number } }).cause?.status).toBe(401);
    expect(bearers(receiver)).toEqual([KEY]);
  });

  test("neither credential reaches the error the caller is handed", async () => {
    const error = await unitFetch("BRAIN", "/memories").catch((thrown: Error) => thrown);
    const shown = JSON.stringify({ message: (error as Error).message, data: (error as { data?: unknown }).data });

    expect(shown).not.toContain(KEY);
    expect(shown).not.toContain(OLD);
  });
});

describe("a call that carries no key", () => {
  test("a refusal is not repeated where the bearer is not the console's key", async () => {
    const response = await roadFetch(`${brain.address}/memories`, { headers: { authorization: `Bearer ${OLD}` } });

    expect(response.status).toBe(403);
    expect(bearers(brain)).toEqual([OLD]);
  });

  test("a refusal is not repeated where the address is no platform unit's", async () => {
    const response = await roadFetch(`${unlisted.address}/servers`, { headers: { authorization: `Bearer ${KEY}` } });

    expect(response.status).toBe(401);
    expect(unlisted.asked).toHaveLength(1);
  });
});

describe("a socket opened to a unit", () => {
  // A unit on its old release refuses any bearer but the old token, the upgrade and the plain GET alike; one that
  // took the key and refuses the person says so.
  const seen: (string | undefined)[] = [];
  let takes = false;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request, serving) {
      const bearer = request.headers.get("authorization")?.replace(/^Bearer /, "");

      seen.push(bearer);

      if (takes) return new Response("no", { status: 403, headers: { "key-taken": "1" } });
      if (bearer !== OLD) return new Response("no", { status: 401 });

      return serving.upgrade(request) ? undefined : new Response("no", { status: 400 });
    },
    websocket: { message: (socket, frame) => void socket.send(frame) }
  });

  afterAll(() => {
    void server.stop(true);
    delete process.env.POCKET_ADDRESS;
    delete process.env.POCKET_TOKEN;
  });

  // Opens a socket to the unit at `port`, and answers once it stands open or the caller is told of its end.
  async function opened(port: number): Promise<{ made: WebSocket[]; socket: WebSocket | null }> {
    process.env.POCKET_ADDRESS = `http://127.0.0.1:${port}`;
    process.env.POCKET_TOKEN = OLD;
    seen.length = 0;

    const made: WebSocket[] = [];
    const socket = await new Promise<WebSocket | null>((resolve) => {
      openUpstream(new URL(`ws://127.0.0.1:${port}/live`), new Headers({ authorization: `Bearer ${KEY}` }), `http://127.0.0.1:${port}/live`, travel, {
        socket: (one) => void made.push(one),
        open: resolve,
        message: () => undefined,
        close: () => resolve(null)
      });
    });

    return { made, socket };
  }

  test("a socket whose key is refused is opened once more under the old token, and the first one's end is no end told", async () => {
    takes = false;

    const { made, socket } = await opened(server.port!);

    expect(socket).not.toBeNull();
    expect(seen).toEqual([KEY, KEY, OLD]);
    expect(made).toHaveLength(2);
    socket?.close();
  });

  test("a person's refusal under a key the unit took is not opened again", async () => {
    takes = true;

    const { made, socket } = await opened(server.port!);

    expect(socket).toBeNull();
    expect(seen).toEqual([KEY, KEY]);
    expect(made).toHaveLength(1);
  });

  test("a unit that is not reached is not opened again", async () => {
    const gone = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
    const port = gone.port!;

    await gone.stop(true);

    const { made, socket } = await opened(port);

    expect(socket).toBeNull();
    expect(made).toHaveLength(1);
  });
});
