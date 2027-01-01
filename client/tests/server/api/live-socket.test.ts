import { afterAll, describe, expect, setSystemTime, spyOn, test } from "bun:test";

import "../../support/nitro";
import { globalsRestoredAfter } from "../../support/globals";
import { dirname } from "node:path";

import { createApp, createRouter, defineEventHandler, sealSession } from "h3";

import { signIn } from "../../../apps/web/server/utils/account-service";
import { forgetSectionAccess } from "../../../apps/web/server/utils/section-access";
import { forgetAttachments, keepAttachments, SPEECH_SLOT } from "../../../apps/web/server/utils/slots";
import { LANGUAGE_COOKIE } from "../../../apps/web/shared/languages";
import { standInAccountService } from "../../support/account-service";
import { answer, attachTo, standIn } from "../../support/units";
import { scratchWebDatabase } from "../../support/web-database";

import type { Server, WebSocketHandler } from "bun";

// A live talk's socket (docs/web.md, 「The live talk's socket」): who it opens for, and each part and other sound the
// hearing stream tells cut from the browser's sound and kept by the receiver, in the order told.

const ROOM = -32;
const OTHER_ROOM = -33;
const SESSION = { name: "nuxt-session", password: "live-socket-test-password-0123456789" };

const globals: Record<string, unknown> = globalThis;

globalsRestoredAfter(["defineNitroPlugin", "useRuntimeConfig"]);
globals.defineNitroPlugin = (plugin: unknown) => plugin;
globals.useRuntimeConfig = () => ({ app: { baseURL: "/" }, session: SESSION });

await scratchWebDatabase();

const accounts = standInAccountService({ users: [{ id: 1, name: "tester", password: "a password", administrator: true }, { id: 7, name: "member", password: "a password" }] });

process.env.WEB_SERVER_ADDRESS = accounts.address;
process.env.WEB_SERVER_TOKEN = accounts.token;

// Whose private room the room is.
let privateOf: number | null = 1;
// Refusals still to be answered with `no-talk`.
let lost = 0;
const parts: FormData[] = [];
const sounds: FormData[] = [];
const talks: { method: string; body: unknown }[] = [];
const renewals: unknown[] = [];
// What a renewal's answer waits for.
let renewalHeld: Promise<void> | null = null;
// The statuses the next openings and parts are refused with.
const refusedOpenings: number[] = [];
const refusedParts: number[] = [];
// How far the talk's kept parts reach, and what a part's keeping waits for.
let keptTo = 0;
let holding: Promise<void> | null = null;
let nextMessage = 40;
// The hearing stream's numbers of the parts that leave nothing in the room.
const emptyParts = new Set<number>();
// What the receiver was told, in the order it arrived.
const told: string[][] = [];
let slow = false;
// The lines asked over UDP, as the receiver was asked for them.
const asked: { path: string; body: unknown }[] = [];
// The lines the receiver answers its talk's writes with; none is answered while undefined.
let lines: string[] | undefined;

const receiver = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const path = new URL(request.url).pathname.replace(`/rooms/${OTHER_ROOM}`, `/rooms/${ROOM}`);

    if (path === `/rooms/${ROOM}`) return answer({ id: ROOM, title: null, privateOf, sealed: false, senders: [] });
    if (path === `/rooms/${ROOM}/own-room`) return answer({ supervisor: "agent-a" });
    if (path.startsWith("/accounts/")) return answer({ rooms: [ROOM, OTHER_ROOM] });

    if (path === `/rooms/${ROOM}/live-talks`) {
      if (request.method === "PUT") {
        renewals.push(await request.json());
        await renewalHeld;
        if (lost === 0) return answer({});

        lost -= 1;

        return answer({ code: "no-talk", error: "No such talk." }, 404);
      }

      const refusal = request.method === "POST" ? refusedOpenings.shift() : undefined;

      if (refusal !== undefined) return answer({ code: "refused", error: "Refused." }, refusal);

      talks.push({ method: request.method, body: await request.json() });

      return answer(request.method === "POST" ? { talk: `${ROOM}-1000`, voices: [{ key: "key-1", name: "tester" }], names: ["Agent A", "tester"], lines, betweenLinesMs: 800, kept: keptTo } : {});
    }

    const beside = /\/(live-hearing|live-rests|live-lines\/\d+\/sounded|live-lines\/\d+\/voice-faults)$/.exec(path)?.[1];

    if (beside !== undefined) {
      told.push([request.method, beside, await request.text()]);

      return answer(beside.endsWith("sounded") ? { stages: { totalMs: 900 }, lines } : {});
    }

    if (path.endsWith("/live-talks/line")) {
      asked.push({ path, body: await request.json() });

      // A line that stops short, with nothing said of how it ended.
      return new Response(`${JSON.stringify({ began: 960 })}\n`);
    }

    if (path === `/rooms/${ROOM}/live-sounds`) {
      sounds.push(await request.formData());

      return answer({ messageId: nextMessage++ });
    }

    if (path === `/rooms/${ROOM}/live-parts`) {
      const form = await request.formData();
      const refusal = refusedParts.shift();

      if (refusal !== undefined) return answer({ code: "not-ready", error: "Not serving." }, refusal);

      if (lost > 0) {
        lost -= 1;

        return answer({ code: "no-talk", error: "No such talk." }, 404);
      }

      await holding;
      told.push([request.method, "live-parts", ""]);
      parts.push(form);
      // The first is answered late, so the order kept is the socket's own.
      if (parts.length === 1 || slow) await Bun.sleep(30);

      const empty = emptyParts.has((JSON.parse(String(form.get("part"))) as { id: number }).id);

      return answer({ messageId: empty ? null : nextMessage++, speaker: parts.length === 1 ? "tester" : "guest", unknown: null, lines, ...(parts.length === 2 && { held: [{ messageId: 39 }] }) });
    }

    return answer({ code: "not-found", error: "Not served here." }, 404);
  }
});

process.env.RECEIVER_ADDRESS = `http://127.0.0.1:${receiver.port}`;
process.env.RECEIVER_TOKEN = "stand-in";

standIn("AGENCY", () => answer({ items: [{ name: "agent-a", ownerAccount: 1, voice: "voice-a", liveOn: true, liveSilenceMs: 300, livePatienceMs: 1200 }], more: false }));

const hearing = { opened: [] as { url: string; owner: string | null }[], frames: [] as (string | number[])[], socket: null as null | { send(data: string): void } };

const voice = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request, server) {
    hearing.opened.push({ url: request.url, owner: request.headers.get("owner-key") });

    return server.upgrade(request, { data: undefined }) ? undefined : new Response("no upgrade", { status: 400 });
  },
  websocket: {
    open(socket) {
      hearing.socket = socket;
    },
    message(_socket, message) {
      hearing.frames.push(typeof message === "string" ? message : [...message]);
    }
  }
});

attachTo("receiver/speech", "voice", `http://127.0.0.1:${voice.port}`);

interface Adapter {
  handleUpgrade: (request: Request, server: Server<unknown>) => Promise<Response | undefined>;
  websocket: WebSocketHandler<unknown>;
}

const adapterOf = (await import(Bun.resolveSync("crossws/adapters/bun", dirname(Bun.resolveSync("h3", import.meta.dir))))).default as (options: unknown) => Adapter;
const route = (await import("../../../apps/web/server/api/rooms/[chatId]/live")).default;
const { holdAsPerson, LIVE_PACE, talkHeld } = await import("../../../apps/web/server/utils/live-socket");
const { standSocketLookup } = await import("../../../apps/web/server/plugins/sockets");

const app = createApp();
const router = createRouter();

app.use("/", defineEventHandler(() => undefined));
router.use("/api/rooms/:chatId/live", route as never);
app.use("/", router.handler);
standSocketLookup({ h3App: app, router });

const adapter = adapterOf(app.websocket);
const console_ = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  websocket: adapter.websocket as WebSocketHandler<undefined>,
  async fetch(request, server) {
    return (await adapter.handleUpgrade(request, server)) ?? new Response(null);
  }
});

afterAll(() => {
  // The member's sections are held a moment by their id, which another file of this process reads.
  forgetSectionAccess("7");
  void console_.stop(true);
  void voice.stop(true);
  void receiver.stop(true);
  accounts.stop();

  for (const name of ["WEB_SERVER", "RECEIVER"]) {
    delete process.env[`${name}_ADDRESS`];
    delete process.env[`${name}_TOKEN`];
  }
});

async function cookieOf(id: number, name: string): Promise<string> {
  const data = { administrator: false, user: { id, name }, remember: false, loggedInAt: Date.now(), sid: await signIn(name, "a password", "127.0.0.1") };
  const sealed = await sealSession({ context: { sessions: { [SESSION.name]: { id: crypto.randomUUID(), createdAt: Date.now(), data } } } } as never, SESSION);

  return `${SESSION.name}=${encodeURIComponent(sealed)}`;
}

const tester = await cookieOf(1, "tester");

function opened(cookie: string | null, query = "since=1000", room = ROOM) {
  const SocketWith = WebSocket as new (url: string, options: string | string[] | Bun.WebSocketOptions) => WebSocket;
  const socket = new SocketWith(`ws://127.0.0.1:${console_.port}/api/rooms/${room}/live?${query}`, { headers: cookie === null ? {} : { cookie } });
  const heard: Record<string, unknown>[] = [];
  const closed = new Promise<number>((resolve) => socket.addEventListener("close", (close) => resolve(close.code)));

  socket.addEventListener("message", (message) => heard.push(JSON.parse(String(message.data)) as Record<string, unknown>));

  return { socket, heard, closed };
}

async function until(holds: () => boolean): Promise<void> {
  for (let tries = 0; tries < 300 && !holds(); tries++) await Bun.sleep(10);

  expect(holds()).toBe(true);
}

const samples = (...values: number[]): Uint8Array<ArrayBuffer> => new Uint8Array(new Int16Array(values).buffer);
const part = (id: number, from: number, to: number) => JSON.stringify({ type: "part", id, text: `part ${id}`, from, to, more: false, quietMs: 700, timings: { settledMs: 9 }, speaker: { key: `key-${id}`, unknown: null, number: id, settled: true } });

async function soundOf(form: FormData): Promise<number[]> {
  return [...new Int16Array((await (form.get("file") as File).arrayBuffer()).slice(44))];
}

describe("a live talk's socket", () => {
  test("closes with nothing opened for nobody signed in, another account's room, and a member who may not write rooms", async () => {
    // Refused at the door, the socket is told nothing; one let past it would be told why no talk opens.
    const refused = async (cookie: string | null) => {
      const { closed, heard } = opened(cookie);

      expect(await closed).toBe(1008);
      expect(heard).toEqual([]);
    };

    await refused(null);

    try {
      privateOf = null;
      await refused(await cookieOf(7, "member"));
      privateOf = 7;
      await refused(tester);
    } finally {
      privateOf = 1;
    }

    expect(talks).toEqual([]);
    expect(hearing.opened).toEqual([]);
  });

  test("holds the talk for its own account while a socket stands, and a moment after the last one", async () => {
    expect(talkHeld(ROOM, "1")).toBe(false);

    const { socket, heard } = opened(tester);

    await until(() => heard.some((event) => event.type === "ready"));
    expect([talkHeld(ROOM, "1"), talkHeld(ROOM, "7")]).toEqual([true, false]);

    const before = talks.length;

    socket.close();
    await until(() => talks.length > before);
    expect([talkHeld(ROOM, "1"), talkHeld(ROOM, "1", Date.now() + 5_000)]).toEqual([true, false]);

    talks.length = 0;
    hearing.opened.length = 0;
  });

  test("hands where a line is heard to the hearing that stands, as how long ago it was, and holds none for later", async () => {
    hearing.frames.length = 0;

    const { socket, heard } = opened(tester, "since=1000");
    const said = (second: number, over: Record<string, unknown> = {}) => socket.send(JSON.stringify({ type: "heard", briefingId: 5, phase: "playing", second, at: Date.now() - 40, ...over }));

    await new Promise((resolve) => socket.addEventListener("open", resolve));
    said(9);
    await until(() => heard.some((event) => event.type === "ready"));
    said(1, { phase: "humming" });
    said(1, { briefingId: "5" });
    said(Number.NaN);
    said(1, { at: Date.now() - 61_000 });
    said(-0.05);
    await until(() => hearing.frames.length > 0);

    const words = hearing.frames.map((frame) => JSON.parse(frame as string) as { heard: Record<string, unknown> });

    expect(words).toEqual([{ heard: { briefingId: 5, phase: "playing", placeMs: -50, agoMs: expect.any(Number) } }]);
    expect(words[0]!.heard.agoMs).toBeGreaterThanOrEqual(40);
    expect(new URL(hearing.opened.at(-1)!.url).searchParams.get("agents")).toBe("agent-a");

    const before = talks.length;

    socket.close();
    await until(() => talks.length > before);
    talks.length = 0;
    hearing.opened.length = 0;
    hearing.frames.length = 0;
  });

  test("keeps each part's and sound's own sound in the order told, what was said over the agent with its part", async () => {
    const { socket, heard } = opened(`${tester}; ${LANGUAGE_COOKIE}=ko`);
    const words = (type: string): number => heard.filter((event) => event.type === type).length;

    await until(() => words("ready") === 1);
    socket.send(samples(1, 2, 3, 4));
    await until(() => hearing.frames.length === 1);
    // The next part's speech begins over the agent while the first is still to come.
    socket.send(JSON.stringify({ type: "over" }));
    socket.send(JSON.stringify({ type: "cut", messageId: "9007199254740993", seconds: 1.5 }));
    socket.send(samples(5, 6, 7, 8));
    await until(() => hearing.frames.length === 2);

    lost = 1;
    hearing.socket!.send(part(1, 0, 3));
    hearing.socket!.send(part(2, 3, 6));
    // It began before the part told last ended.
    hearing.socket!.send(JSON.stringify({ type: "sound", id: 3, from: 4, to: 8, sounds: [{ name: "Dog", code: "dog", score: 0.9 }] }));
    hearing.socket!.send(JSON.stringify({ type: "speaking", on: false }));
    hearing.socket!.send(JSON.stringify({ type: "quiet", to: 7 }));
    await until(() => words("quiet") === 1);

    // What follows the parts is told after them, however long they took to keep.
    expect(heard.map((event) => event.type)).toEqual(["ready", "part", "part", "speaking", "quiet"]);
    expect(heard[0]).toEqual({ type: "ready", betweenLinesMs: 800 });
    expect(heard[1]).toMatchObject({ messageId: "40", text: "part 1", to: 3, held: [], voice: { number: 1, speaker: "tester", unknown: null, settled: true } });
    expect(heard[2]).toMatchObject({ held: ["39"] });
    expect(Number(parts[0]!.get("lag"))).toBeGreaterThanOrEqual(0);
    expect(await Promise.all(parts.map(soundOf))).toEqual([[1, 2, 3], [4, 5, 6]]);
    expect(await Promise.all(sounds.map(soundOf))).toEqual([[5, 6, 7, 8]]);
    // No words of agreement are sent; the receiver has its own.
    expect(parts.map((form) => [form.has("agreements"), form.has("passing")])).toEqual(Array(2).fill([false, false]));
    expect(parts.map((form) => form.get("cut"))).toEqual([null, '{"messageId":9007199254740993,"seconds":1.5}']);
    expect(parts[0]!.get("part")).toBe(part(1, 0, 3));

    // A name a part was kept under is known to the words that follow it.
    hearing.socket!.send(JSON.stringify({ type: "partial", text: "so", speaker: { key: "key-2", number: 2, settled: true } }));
    // What the quiet let go is not cut again.
    socket.send(samples(9, 10));
    await until(() => hearing.frames.length === 3 && words("partial") === 1);
    expect(heard.find((event) => event.type === "partial")).toMatchObject({ voice: { number: 2, speaker: "guest" } });
    hearing.socket!.send(part(3, 0, 10));
    await until(() => words("part") === 3);
    expect(await soundOf(parts[2]!)).toEqual([8, 9, 10]);

    expect(hearing.opened[0]!.owner).toBe("1");
    // The screen's language is not the one spoken.
    expect(new URL(hearing.opened[0]!.url).searchParams.has("language")).toBe(false);
    expect(new URL(hearing.opened[0]!.url).searchParams.get("patienceMs")).toBe("1200");
    expect(new URL(hearing.opened[0]!.url).searchParams.get("expected")).toBe("key-1");
    expect(new URL(hearing.opened[0]!.url).searchParams.get("names")).toBe("Agent A,tester");
    // Opened, then opened again for the talk the receiver held no longer.
    expect(talks.map((one) => one.method)).toEqual(["POST", "POST"]);

    socket.close();
    await until(() => talks.length === 3);
    expect(talks[2]).toEqual({ method: "DELETE", body: { account: 1, since: 1000, lost: false } });
  });

  test("tells the receiver of the hearing after the parts before its end, of a rested part and of a line heard", async () => {
    const { socket, heard } = opened(tester);
    const words = (type: string): number => heard.filter((event) => event.type === type).length;

    told.length = 0;
    talks.length = 0;
    await until(() => words("ready") === 1);

    const frames = hearing.frames.length;

    socket.send(samples(1, 2, 3, 4));
    await until(() => hearing.frames.length > frames);
    hearing.socket!.send(JSON.stringify({ type: "speaking", on: true }));
    slow = true;
    hearing.socket!.send(JSON.stringify({ type: "part", id: 5, text: "and", from: 0, to: 3, more: true, speaksOn: false }));
    hearing.socket!.send(JSON.stringify({ type: "speaking", on: false }));
    hearing.socket!.send(JSON.stringify({ type: "quiet", to: 3 }));
    hearing.socket!.send(JSON.stringify({ type: "rested", part: 5 }));
    await until(() => told.length === 4);

    const message = nextMessage - 1;
    const talk = `${ROOM}-1000`;

    expect(told).toEqual([
      ["PUT", "live-hearing", `{"account":1,"talk":"${talk}","on":true}`],
      ["POST", "live-parts", ""],
      ["PUT", "live-hearing", `{"account":1,"talk":"${talk}","on":false}`],
      ["POST", "live-rests", `{"account":1,"talk":"${talk}","messageId":${message}}`]
    ]);
    expect(talks[0]).toMatchObject({ body: { tellsSounded: true } });

    // A part whose speaker goes on, still being kept as the next one and the end of speech are told.
    told.length = 0;
    hearing.socket!.send(JSON.stringify({ type: "speaking", on: true }));
    hearing.socket!.send(JSON.stringify({ type: "part", id: 6, text: "and", from: 0, to: 3, speaksOn: true, quietMs: 400 }));
    hearing.socket!.send(JSON.stringify({ type: "part", id: 7, text: "so", from: 3, to: 4 }));
    hearing.socket!.send(JSON.stringify({ type: "speaking", on: false }));
    await until(() => told.filter(([, path]) => path === "live-hearing").length === 3);

    const hearings = told.filter(([, path]) => path === "live-hearing").map(([, , body]) => JSON.parse(body!) as { on: boolean; agoMs?: number });

    expect(hearings.map((said) => said.on)).toEqual([true, true, false]);
    expect(hearings[1]!.agoMs).toBeGreaterThanOrEqual(400);

    told.length = 0;
    socket.send(JSON.stringify({ type: "sounded", messageId: "9007199254740993", agoMs: 4.6, playMs: 120 }));
    await until(() => words("stages") === 1);
    expect(told[0]).toEqual(["PUT", "live-lines/9007199254740993/sounded", `{"account":1,"talk":"${talk}","agoMs":5,"playMs":120}`]);
    expect(heard.at(-1)).toEqual({ type: "stages", messageId: "9007199254740993", stages: { totalMs: 900 } });

    told.length = 0;
    socket.send(JSON.stringify({ type: "voice-fault", messageId: "20", code: "unheard-of" }));
    socket.send(JSON.stringify({ type: "voice-fault", messageId: "21", code: "dry", gap: { atMs: 900, gapMs: 120, bytes: 4096, waitMs: "long", other: 1 } }));
    await until(() => told.length > 0);
    expect(told).toEqual([["PUT", "live-lines/21/voice-faults", `{"account":1,"talk":"${talk}","code":"dry","gap":{"atMs":900,"gapMs":120,"bytes":4096}}`]]);

    socket.close();
  });

  test("tells the browser of a device heard, and the hearing of a voice restored in its own talk alone", async () => {
    const start = hearing.frames.length;
    const { socket, heard } = opened(tester);

    await until(() => heard.some((event) => event.type === "ready"));
    hearing.socket!.send(JSON.stringify({ type: "background", on: true }));
    await until(() => heard.some((event) => event.type === "background"));
    expect(heard.at(-1)).toEqual({ type: "background", on: true });

    holdAsPerson(ROOM, `${ROOM}-999`, 3);
    holdAsPerson(-5, `${ROOM}-1000`, 4);
    holdAsPerson(ROOM, `${ROOM}-1000`, 0);
    await until(() => hearing.frames.length === start + 1);
    expect(hearing.frames.slice(start)).toEqual([JSON.stringify({ person: 0 })]);
    socket.close();
  });

  test("gives words said of the agent's voice after their own end had come to the part they were said of", async () => {
    const start = hearing.frames.length;
    const { socket, heard } = opened(tester);
    const words = (type: string): number => heard.filter((event) => event.type === type).length;

    await until(() => words("ready") === 1);
    parts.length = 0;
    socket.send(samples(1, 2, 3, 4));
    hearing.socket!.send(part(1, 0, 2));
    await until(() => words("part") === 1);
    hearing.socket!.send(JSON.stringify({ type: "speaking", on: true }));
    await until(() => words("speaking") === 1);
    socket.send(samples(5, 6, 7, 8));
    socket.send(JSON.stringify({ type: "over" }));
    socket.send(JSON.stringify({ type: "cut", messageId: "41", seconds: 1 }));
    await until(() => hearing.frames.length === start + 2);
    // The words ended before the server was told they were said over the agent.
    hearing.socket!.send(part(2, 2, 4));
    await until(() => words("part") === 2);

    expect(parts.map((form) => form.get("cut") !== null)).toEqual([false, true]);
    socket.close();
  });

  test("tells the hearing stream what was said before as it opens and as that changes, never the browser", async () => {
    const start = hearing.frames.length;
    const texts = (): unknown[] => hearing.frames.slice(start).filter((frame) => typeof frame === "string").map((frame) => JSON.parse(frame));

    lines = ["The kettle is on."];

    try {
      const { socket, heard } = opened(tester);
      const words = (type: string): number => heard.filter((event) => event.type === type).length;
      const told = async (from: number, to: number) => {
        hearing.socket!.send(part(from, from, to));
        await until(() => words("part") === from);
      };

      await until(() => words("ready") === 1);
      socket.send(samples(1, 2, 3, 4));
      await until(() => hearing.frames.length === start + 2);
      expect(typeof hearing.frames[start]).toBe("string");

      lines = ["The kettle is on.", "Two cups or three?"];
      await told(1, 2);
      // The same lines again, then none told at all.
      await told(2, 3);
      lines = undefined;
      await told(3, 4);
      lines = ["Three cups it is."];
      socket.send(JSON.stringify({ type: "sounded", messageId: "7", agoMs: 1, playMs: 1 }));
      await until(() => texts().length === 3);
      lines = [];
      await told(4, 5);
      await until(() => texts().length === 4);

      expect(texts()).toEqual([
        { lines: ["The kettle is on."] },
        { lines: ["The kettle is on.", "Two cups or three?"] },
        { lines: ["Three cups it is."] },
        { lines: [] }
      ]);
      expect(heard.filter((event) => "lines" in event)).toEqual([]);
      socket.close();
    } finally {
      lines = undefined;
    }
  });
  test("renews the talk while its socket is open, sound or none, and neither renews nor opens it again once closed", async () => {
    const pace = LIVE_PACE.renewEveryMs;
    const logged = spyOn(console, "info").mockImplementation(() => undefined);
    const gate = Promise.withResolvers<void>();

    LIVE_PACE.renewEveryMs = 20;

    try {
      const { socket, heard } = opened(tester);

      await until(() => heard.some((event) => event.type === "ready"));
      talks.length = 0;
      renewals.length = 0;
      await until(() => renewals.length >= 2);
      expect(renewals[0]).toMatchObject({ account: 1, since: 1000 });

      lost = 1;
      await until(() => talks.length === 1);
      expect(talks[0]!.method).toBe("POST");

      // Closed while a renewal is unanswered, which is then told the talk is gone.
      renewalHeld = gate.promise;

      const before = renewals.length;

      await until(() => renewals.length > before);
      lost = 1;
      logged.mockClear();
      socket.close();
      await until(() => logged.mock.calls.some(([line]) => String(line).includes("socket closed")));
      gate.resolve();
      await until(() => talks.length === 2);

      const renewed = renewals.length;

      await Bun.sleep(60);
      expect(renewals).toHaveLength(renewed);
      expect(talks.map((one) => one.method)).toEqual(["POST", "DELETE"]);
    } finally {
      LIVE_PACE.renewEveryMs = pace;
      renewalHeld = null;
      lost = 0;
      gate.resolve();
      logged.mockRestore();
    }
  });

  test("lets a talk go as lost where its connection broke, and as ended where its person closed any socket of it", async () => {
    const logged = spyOn(console, "info").mockImplementation(() => undefined);
    const closes = (): number => logged.mock.calls.filter(([line]) => String(line).includes("socket closed")).length;
    const standing = async () => {
      const one = opened(tester, "since=2000");

      await until(() => one.heard.some((event) => event.type === "ready"));

      return one;
    };
    const letGoAs = async (close: () => void) => {
      talks.length = 0;
      close();
      await until(() => talks.some((one) => one.method === "DELETE"));

      return (talks.find((one) => one.method === "DELETE")!.body as { lost: boolean }).lost;
    };

    try {
      const ended = await standing();

      expect(await letGoAs(() => ended.socket.close())).toBe(false);

      const broken = await standing();

      expect(await letGoAs(() => broken.socket.terminate())).toBe(true);

      // The old socket of a reconnected talk is noticed gone only after its person ended the talk on the new one.
      const old = await standing();
      const next = await standing();
      const before = closes();

      next.socket.close();
      await until(() => closes() === before + 1);
      expect(await letGoAs(() => old.socket.terminate())).toBe(false);
    } finally {
      logged.mockRestore();
    }
  });

  test("posts a part of a backlog with more to come, and rests the last once the hearing has caught up", async () => {
    const { socket, heard } = opened(tester, "since=3000");
    const words = (type: string): number => heard.filter((event) => event.type === type).length;
    const late = (id: number, from: number, to: number, behindMs: number) => JSON.stringify({ type: "part", id, text: `part ${id}`, from, to, more: false, timings: { behindMs } });
    const quiet = async (to: number, nth: number) => {
      hearing.socket!.send(JSON.stringify({ type: "quiet", to }));
      await until(() => words("quiet") === nth);
    };

    await until(() => words("ready") === 1);
    parts.length = 0;
    told.length = 0;

    const frames = hearing.frames.length;

    socket.send(samples(1, 2, 3, 4, 5, 6, 7, 8));
    await until(() => hearing.frames.length > frames);
    hearing.socket!.send(late(30, 0, 2, 4000));
    hearing.socket!.send(late(31, 2, 4, 3000));
    await quiet(4, 1);
    await quiet(8, 2);
    await quiet(8, 3);
    socket.send(samples(9, 10));
    await until(() => hearing.frames.length > frames + 1);

    const live = late(32, 8, 10, 100);

    hearing.socket!.send(live);
    await quiet(10, 4);

    expect(parts.map((form) => (JSON.parse(String(form.get("part"))) as { more: boolean }).more)).toEqual([true, true, false]);
    expect(parts[2]!.get("part")).toBe(live);

    // A part that leaves nothing, behind or not, takes no answer from the one before it.
    emptyParts.add(34).add(36);
    socket.send(samples(11, 12, 13, 14));
    await until(() => hearing.frames.length > frames + 2);
    hearing.socket!.send(late(33, 10, 11, 3000));
    hearing.socket!.send(late(34, 11, 12, 3000));
    await quiet(14, 5);
    socket.send(samples(15, 16));
    await until(() => hearing.frames.length > frames + 3);
    hearing.socket!.send(late(35, 14, 15, 3000));
    hearing.socket!.send(late(36, 15, 16, 100));
    await quiet(16, 6);

    const idOf = (text: string): number => Number(heard.find((event) => event.text === text)!.messageId);
    const rests = (): number[] => told.filter(([, path]) => path === "live-rests").map(([, , body]) => (JSON.parse(body!) as { messageId: number }).messageId);

    await until(() => rests().length === 3);
    expect(rests()).toEqual([idOf("part 31"), idOf("part 33"), idOf("part 35")]);
    emptyParts.clear();
    socket.close();
  });

  test("asks a line over UDP of its own room and talk alone, and tells one cut short as lost", async () => {
    using _info = spyOn(console, "info").mockImplementation(() => {});

    const { socket, heard } = opened(tester, "since=9000");

    await until(() => heard.some((event) => event.type === "ready"));
    socket.send(JSON.stringify({ type: "line", briefingId: 7, from: 1.5, n: 3, chatId: 9, account: 9, since: 9 }));
    await until(() => heard.filter((event) => event.type === "line").length === 2);
    expect(asked).toEqual([{ path: `/rooms/${ROOM}/live-talks/line`, body: { account: 1, since: 9000, briefingId: 7, from: 1.5 } }]);
    expect(heard.filter((event) => event.type === "line")).toEqual([{ type: "line", n: 3, began: 960 }, { type: "line", n: 3, lost: true }] as never);
    socket.close(1000);
  });

  test("logs a failed connection over UDP as one line of known words and numbers alone", async () => {
    const logged = spyOn(console, "info").mockImplementation(() => undefined);
    const { socket, heard } = opened(tester, "since=9500");
    const lines = () => logged.mock.calls.map(([line]) => String(line)).filter((line) => line.includes("sound over UDP failed"));

    try {
      await until(() => heard.some((event) => event.type === "ready"));
      socket.send(JSON.stringify({ type: "udp", udp: "failed", stage: "made-up\nforged" }));
      socket.send(JSON.stringify({ type: "udp", udp: "failed", stage: "no-connection", error: "a\nforged", ice: "forged", offerMs: "forged", answerMs: 40, extra: "forged", pairs: Array(40).fill({ local: "name", remote: "forged", sent: 3 }) }));
      await until(() => lines().length === 1);

      const report = JSON.parse(lines()[0]!.slice(lines()[0]!.indexOf("{"))) as { pairs: unknown[] };

      expect(report).toMatchObject({ stage: "no-connection", error: null, ice: null, offerMs: null, answerMs: 40 });
      expect(report.pairs.length).toBe(16);
      expect(lines()[0]).not.toMatch(/forged|\n/);
      socket.close(1000);
    } finally {
      logged.mockRestore();
    }
  });

  test("answers each beat by its number, and logs the gap the sound is back from", async () => {
    const logged = spyOn(console, "info").mockImplementation(() => undefined);
    const { socket, heard } = opened(tester, "since=4000");
    const beats = () => heard.filter((event) => event.type === "beat");
    const beat = (n: number, broke: unknown = null) => socket.send(JSON.stringify({ type: "beat", n, sleptMs: 0, unmadeMs: 0, hidden: false, offline: false, broke }));
    const frames = hearing.frames.length;

    try {
      await until(() => heard.some((event) => event.type === "ready"));

      const start = Date.now();

      setSystemTime(new Date(start));
      socket.send(samples(1));
      await until(() => hearing.frames.length === frames + 1);
      setSystemTime(new Date(start + 3_000));
      socket.send(samples(2));
      // Words where a number belongs, which is neither answered nor logged.
      beat(1, "what was said");
      beat(2);
      await until(() => beats().length === 1);
      expect(beats()).toEqual([{ type: "beat", n: 2 }]);

      const gaps = logged.mock.calls.map(([line]) => String(line)).filter((line) => line.includes("sound gap"));

      expect(gaps).toHaveLength(1);
      expect(gaps[0]).toContain('"gapMs":3000');
      expect(gaps[0]).not.toContain("what was said");
    } finally {
      setSystemTime();
      socket.close();
      logged.mockRestore();
    }
  });

  test("ends a talk the receiver refuses, and has one it does not serve opened again", async () => {
    for (const [status, code, closing] of [[403, "unavailable", 1008], [503, "unreachable", 1011]] as const) {
      refusedOpenings.push(status);

      const { closed, heard } = opened(tester, "since=5000");

      expect(await closed).toBe(closing);
      expect(heard).toEqual([{ type: "failed", code }]);
    }
  });

  test("asks to be tried again until the attached services are known", async () => {
    forgetAttachments();

    const early = opened(tester, "since=5000");

    expect(await early.closed).toBe(1013);
    expect(early.heard).toEqual([]);

    keepAttachments([{ service: "voice", address: `http://127.0.0.1:${voice.port}`, icon: "", links: [], name: { en: "voice" }, fills: [{ slot: SPEECH_SLOT }] }]);

    const { socket, heard } = opened(tester, "since=5000");

    await until(() => heard.some((event) => event.type === "ready"));
    socket.close();
  });

  test("gives the hearing silence for sound sent again that was kept, and tells where each part lies", async () => {
    keptTo = 102;
    parts.length = 0;
    hearing.frames.length = 0;

    const { socket, heard } = opened(tester, "since=5000&at=100");

    // Sent before the talk is open, so it waits for the hearing stream.
    socket.addEventListener("open", () => socket.send(samples(1, 2, 3)));

    try {
      await until(() => heard.some((event) => event.type === "ready") && hearing.frames.length === 1);
      socket.send(samples(4, 5));
      await until(() => hearing.frames.length === 2);
      expect(hearing.frames).toEqual([[...samples(0, 0, 3)], [...samples(4, 5)]]);

      hearing.socket!.send(part(20, 2, 5));
      await until(() => heard.some((event) => event.type === "part"));
      expect(JSON.parse(String(parts[0]!.get("part")))).toMatchObject({ id: 20, from: 2, to: 5, end: 105 });
      expect(await soundOf(parts[0]!)).toEqual([3, 4, 5]);
    } finally {
      keptTo = 0;
    }

    socket.close();
  });

  test("opens a talk again only once an earlier socket of it has posted its parts", async () => {
    const gate = Promise.withResolvers<void>();
    const first = opened(tester, "since=5000");
    const openings = (): number => talks.filter((one) => one.method === "POST").length;

    await until(() => first.heard.some((event) => event.type === "ready"));

    const frames = hearing.frames.length;

    first.socket.send(samples(1, 2));
    await until(() => hearing.frames.length > frames);
    holding = gate.promise;

    try {
      hearing.socket!.send(part(21, 0, 2));
      hearing.socket!.send(JSON.stringify({ type: "partial", text: "so" }));
      await until(() => first.heard.some((event) => event.type === "partial"));
      first.socket.close();

      const before = openings();
      const next = opened(tester, "since=5000");

      await Bun.sleep(100);
      expect(openings()).toBe(before);
      gate.resolve();
      await until(() => next.heard.some((event) => event.type === "ready"));
      expect(openings()).toBe(before + 1);
      next.socket.close();
    } finally {
      holding = null;
      gate.resolve();
    }
  });

  test("posts a part again while the receiver is away, keeping each once and in order", async () => {
    const pace = LIVE_PACE.repostEveryMs;
    const { socket, heard } = opened(tester, "since=5000");
    const words = (): Record<string, unknown>[] => heard.filter((event) => event.type === "part" || event.type === "failed");

    await until(() => heard.some((event) => event.type === "ready"));
    parts.length = 0;
    LIVE_PACE.repostEveryMs = 5;

    try {
      const frames = hearing.frames.length;

      socket.send(samples(1, 2, 3, 4));
      await until(() => hearing.frames.length > frames);
      refusedParts.push(502, 503, 504);
      hearing.socket!.send(part(8, 0, 2));
      hearing.socket!.send(part(9, 2, 4));
      await until(() => words().length === 2);
      expect(words().map((event) => event.text)).toEqual(["part 8", "part 9"]);
      expect(await Promise.all(parts.map(soundOf))).toEqual([[1, 2], [3, 4]]);

      // A refusal of the part itself is not asked again.
      refusedParts.push(400);
      hearing.socket!.send(part(10, 0, 4));
      await until(() => words().length === 3);
      expect(words()[2]).toMatchObject({ type: "failed", code: "unkept" });
      expect(parts).toHaveLength(2);
    } finally {
      LIVE_PACE.repostEveryMs = pace;
    }

    socket.close();
  });
});

describe("an account's one live talk", () => {
  const readyAt = async (query: string, room = ROOM) => {
    const one = opened(tester, query, room);

    await until(() => one.heard.some((event) => event.type === "ready"));

    return one;
  };
  const letGone = () => talks.filter((one) => one.method === "DELETE").map((one) => one.body as { since: number; lost: boolean });

  test("closes the one before as ended and refuses it again, while a dropped line of the one standing passes", async () => {
    using _info = spyOn(console, "info").mockImplementation(() => {});

    const first = await readyAt("since=8000");

    talks.length = 0;

    const second = await readyAt("since=8001", OTHER_ROOM);

    expect(await first.closed).toBe(4001);
    expect(first.heard.at(-1)).toEqual({ type: "failed", code: "replaced" });
    await until(() => letGone().some((one) => one.since === 8000));
    expect(letGone()).toEqual([expect.objectContaining({ since: 8000, lost: false })]);

    const openings = talks.length;
    const again = opened(tester, "since=8000");

    expect(await again.closed).toBe(4001);
    expect(talks).toHaveLength(openings);

    second.socket.terminate();
    await until(() => letGone().some((one) => one.since === 8001));

    const back = await readyAt("since=8001&at=4", OTHER_ROOM);

    back.socket.close();
  });

  test("keeps the last words of a talk just ended, on its socket or one opened again, beside a new one", async () => {
    using _info = spyOn(console, "info").mockImplementation(() => {});

    const ending = await readyAt("since=8100");
    const heardBy = hearing.socket!;
    const frames = hearing.frames.length;

    ending.socket.send(JSON.stringify({ type: "leaving" }));
    ending.socket.send(samples(1, 2));
    await until(() => hearing.frames.length > frames);

    const next = await readyAt("since=8101", OTHER_ROOM);

    parts.length = 0;
    heardBy.send(part(50, 0, 2));
    await until(() => ending.heard.some((event) => event.type === "part"));
    expect(await soundOf(parts[0]!)).toEqual([1, 2]);

    ending.socket.terminate();

    const again = await readyAt("since=8100&leaving=1");

    expect(next.socket.readyState).toBe(WebSocket.OPEN);
    again.socket.close();
    next.socket.close();
  });
});
