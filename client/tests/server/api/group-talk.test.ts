import { afterAll, describe, expect, spyOn, test } from "bun:test";

import "../../support/nitro";
import { globalsRestoredAfter } from "../../support/globals";
import { dirname } from "node:path";

import { createApp, createRouter, defineEventHandler, sealSession } from "h3";

import { signIn } from "../../../apps/web/server/utils/account-service";
import { forgetSectionAccess } from "../../../apps/web/server/utils/section-access";
import { SPEECH_SLOT } from "../../../apps/web/server/utils/slots";
import { standInAccountService } from "../../support/account-service";
import { standInHandler } from "../../support/route-handler";
import { answer, attachTo, standIn } from "../../support/units";
import { scratchWebDatabase } from "../../support/web-database";

import type { Server, WebSocketHandler } from "bun";

// A talk of several as the console carries it (docs/web.md, 「The talk of several」): who sits, what of a seat reaches
// the receiver, what another server's connection is handed, and what a talk link opens.

const ROOM = -61;
const TALK = 5;
const TOKEN = "ab".repeat(32);
const CLOSED = "cd".repeat(32);
// A link whose receiver fails as it is asked about.
const FAILING = "ef".repeat(32);
const SESSION = { name: "nuxt-session", password: "group-talk-test-password-0123456789" };
const KEY = "consoles-own-token";

const globals: Record<string, unknown> = globalThis;

globalsRestoredAfter(["defineNitroPlugin", "useRuntimeConfig", "getRouterParam", "signedInUser", "carriesSession", "getCookie", "setCookie", "getRequestURL"]);
globals.defineNitroPlugin = (plugin: unknown) => plugin;
// The console's base path: the root the sockets are stood under, and a named one a link's cookie is written under.
let baseURL = "/";
globals.useRuntimeConfig = () => ({ app: { baseURL }, session: SESSION, public: {} });

await scratchWebDatabase();

const accounts = standInAccountService({ users: [{ id: 1, name: "tester", password: "a password", administrator: true }, { id: 7, name: "member", password: "a password" }] });

process.env.WEB_SERVER_ADDRESS = accounts.address;
process.env.WEB_SERVER_TOKEN = accounts.token;

interface Call {
  method: string;
  path: string;
  authorization: string | null;
  secret: string | null;
  body: unknown;
}

const calls: Call[] = [];
const parts: FormData[] = [];
// What each seat's sound socket was sent, and the words each said of its connection over UDP.
const shared: Buffer[] = [];
const notes: string[] = [];
// Holds the posting of a part until called.
let holding: Promise<void> | null = null;
const offered: { path: string; word: string }[] = [];
const seatSockets = new Set<{ send(data: string): void }>();
const sockets: { path: string; authorization: string | null }[] = [];
let muted = false;
// How far the seat's kept parts reach, and whether the receiver already holds the guest's seat as left.
let kept = 0;
let left = false;

const groupTalk = () => ({
  talkId: TALK,
  seats: [
    { seat: 1, name: "tester", agentName: null, muted, out: false, mine: true },
    { seat: 2, name: "Agent A", agentName: "agent-a", muted: false, out: false, mine: true }
  ],
  absent: []
});
const seated = () => ({ talk: "group-1", seat: 1, names: ["Agent A"], kept, betweenLinesMs: 800, silenceMs: 300, patienceMs: 1200, groupTalk: groupTalk() });

const receiver = Bun.serve<string>({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request, server) {
    const path = new URL(request.url).pathname;

    if (request.headers.get("upgrade") !== null) {
      sockets.push({ path, authorization: request.headers.get("authorization") });
      // A ticket the receiver did not give opens nothing.
      if (path.endsWith("/stream/spent")) return answer({ code: "no-ticket" }, 404);

      return server.upgrade(request, { data: path }) ? undefined : new Response("no upgrade", { status: 400 });
    }

    if (path === `/rooms/${ROOM}`) return answer({ id: ROOM, title: null, privateOf: null, sealed: false, senders: [] });
    if (path.startsWith("/accounts/")) return answer({ rooms: path.startsWith("/accounts/1/") ? [ROOM] : [] });
    if (path === `/talk-links/${TOKEN}`) return answer({ account: 1, roomId: ROOM, talkId: TALK });
    if (path === `/talk-links/${CLOSED}`) return answer({ code: "no-link", error: "The link lets nobody in" }, 404);
    if (path === `/talk-links/${FAILING}`) return answer({ error: "failing-a" }, 500);

    const form = request.headers.get("content-type")?.startsWith("multipart/") === true;
    const body = form || request.method === "GET" ? null : await request.json().catch(() => null);

    calls.push({ method: request.method, path, authorization: request.headers.get("authorization"), secret: request.headers.get("talk-seat"), body });

    if (path === `/rooms/${ROOM}/live-parts` || path === `/talk-links/${TOKEN}/seats/3/parts`) {
      parts.push(await request.formData());
      await holding;

      return answer({ messageId: 40 });
    }

    if (path === `/talk-links/${TOKEN}/seats`) return answer({ ...seated(), seat: 3, account: 1, secret: "the-seat-secret" });
    if (request.method === "DELETE" && path === `/talk-links/${TOKEN}/seats/3`) {
      const gone = left;

      left = true;

      return gone ? answer({ code: "no-seat", error: "The talk has no such seat" }, 404) : answer({});
    }
    // Another account's supervisor.
    if (path === `/rooms/${ROOM}/group-talks/${TALK}/seats/9`) return answer({ code: "not-own-seat", error: "A seat is changed by its own account" }, 403);
    if (path.startsWith(`/rooms/${ROOM}/group-talks/${TALK}/seats`)) return answer(request.method === "POST" ? seated() : { groupTalk: groupTalk() });

    return answer({});
  },
  websocket: {
    open(socket) {
      seatSockets.add(socket);
    },
    close(socket) {
      seatSockets.delete(socket);
    },
    message(socket, message) {
      if (typeof message !== "string") return void shared.push(Buffer.from(message));
      if (!message.includes('"udp"')) return void notes.push(message);

      const path = String(socket.data);

      offered.push({ path, word: message });
      // The receiver's answer to an ask, and to an offer by the seat that made it.
      socket.send(JSON.stringify(message.includes("ask") ? { udp: "ready", stun: [] } : { udp: "answer", sdp: `for ${path}` }));
    }
  }
});

process.env.RECEIVER_ADDRESS = `http://127.0.0.1:${receiver.port}`;
process.env.RECEIVER_TOKEN = KEY;

standIn("AGENCY", () => answer({ items: [{ name: "agent-a", liveSilenceMs: 400, livePatienceMs: 900 }], more: false }));

const hearing = { frames: [] as (string | number[])[], socket: null as null | { send(data: string): void }, urls: [] as string[] };

const voice = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request, server) {
    hearing.urls.push(request.url);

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

attachTo(SPEECH_SLOT, "voice", `http://127.0.0.1:${voice.port}`);

interface Adapter {
  handleUpgrade: (request: Request, server: Server<unknown>) => Promise<Response | undefined>;
  websocket: WebSocketHandler<unknown>;
}

const adapterOf = (await import(Bun.resolveSync("crossws/adapters/bun", dirname(Bun.resolveSync("h3", import.meta.dir))))).default as (options: unknown) => Adapter;
const { standSocketLookup } = await import("../../../apps/web/server/plugins/sockets");
const member = (await import("../../../apps/web/server/api/rooms/[chatId]/group-talk")).default;
const guest = (await import("../../../apps/web/server/api/talk-links/[token]/sound")).default;
const server = (await import("../../../apps/web/server/api/federation/v1/talks/[talk]/stream/[ticket]")).default;

const app = createApp();
const router = createRouter();

app.use("/", defineEventHandler(() => undefined));
router.use("/api/rooms/:chatId/group-talk", member as never);
router.use("/api/talk-links/:token/sound", guest as never);
router.use("/api/federation/v1/talks/:talk/stream/:ticket", server as never);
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

function opened(path: string, cookie: string | null) {
  const SocketWith = WebSocket as new (url: string, options: string | string[] | Bun.WebSocketOptions) => WebSocket;
  const socket = new SocketWith(`ws://127.0.0.1:${console_.port}${path}`, { headers: cookie === null ? {} : { cookie } });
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
const told = (from: number, to: number) => JSON.stringify({ type: "part", id: 1, text: "hello", from, to, more: false, quietMs: 700, timings: {} });
const tester = await cookieOf(1, "tester");
const memberPath = `/api/rooms/${ROOM}/group-talk?since=1000&talk=${TALK}`;

describe("a seat of a talk of several", () => {
  test("is taken by nobody signed out, and by no one outside the room", async () => {
    using _warn = spyOn(console, "warn").mockImplementation(() => {});
    const before = calls.length;

    expect(await opened(memberPath, null).closed).toBe(1008);
    expect(await opened(memberPath, await cookieOf(7, "member")).closed).toBe(1008);
    expect(calls.length).toBe(before);
  });

  test("has its speech posted once and its sound carried to the others until it is muted", async () => {
    using _info = spyOn(console, "info").mockImplementation(() => {});

    const { socket, heard } = opened(memberPath, tester);

    await until(() => heard.some((event) => event.type === "ready") && sockets.some((one) => one.path.endsWith("/seats/1/sound")));
    await Bun.sleep(50);
    socket.send(samples(1, 2, 3, 4));
    await until(() => shared.length === 1 && hearing.frames.length > 0);

    // The waits of the first supervisor the person brought, and a frame under the receiver's head.
    expect(hearing.urls.at(-1)).toContain("silenceMs=400&patienceMs=900");
    expect(shared[0]!.readUInt32LE(8)).toBe(16_000);
    expect([...shared[0]!.subarray(12)]).toEqual([...samples(1, 2, 3, 4)]);

    socket.send(JSON.stringify({ type: "voiced", on: true }));
    socket.send(samples(5, 6));
    socket.send(JSON.stringify({ type: "voiced", on: false }));
    socket.send(samples(7, 8));
    await until(() => shared.length === 3);
    expect(shared.map((frame) => frame.readUInt32LE(4))).toEqual([0, 0x8000_0000, 0]);

    hearing.socket!.send(told(0, 4));
    await until(() => heard.some((event) => event.type === "part"));
    expect(parts.length).toBe(1);
    expect(parts[0]!.get("talk")).toBe("group-1");

    muted = true;
    socket.send(JSON.stringify({ type: "over" }));
    // The seat's own mute reaches the socket with its next renewal or standing note; here the note.
    for (const open of seatSockets) open.send(JSON.stringify({ seats: [{ seat: 1, muted: true }], speaking: [] }));
    await until(() => heard.some((event) => event.type === "standing"));

    const before = shared.length;

    socket.send(samples(9, 9));
    await until(() => hearing.frames.some((frame) => Array.isArray(frame) && frame.length === 4 && frame.every((byte) => byte === 0)));
    expect(shared.length).toBe(before);
    socket.close(1000);
    await until(() => calls.some((call) => call.method === "DELETE" && call.path.endsWith("/seats/1")));
    muted = false;
  });

  test("switched on anew is heard though an earlier switching on reached further, and its resent sound is not", async () => {
    using _info = spyOn(console, "info").mockImplementation(() => {});
    // The earlier switching on, at 2000, kept four samples.
    kept = 2000 * 16 + 4;
    const heardAt = async (since: number): Promise<number[]> => {
      const from = hearing.frames.length;
      const opening = hearing.urls.length;
      const { socket, heard } = opened(`/api/rooms/${ROOM}/group-talk?since=${since}&talk=${TALK}`, tester);

      await until(() => heard.some((event) => event.type === "ready") && hearing.urls.length > opening);
      socket.send(samples(7, 7));
      await until(() => hearing.frames.slice(from).some(Array.isArray));
      socket.close(1000);
      await socket.readyState;

      return hearing.frames.slice(from).find(Array.isArray) as number[];
    };

    expect(await heardAt(2000)).toEqual([0, 0, 0, 0]);
    expect(await heardAt(3000)).toEqual([...samples(7, 7)]);
    kept = 0;
  });

  test("taken over by a later switching on goes on, and a line it then drops is told as lost", async () => {
    using _info = spyOn(console, "info").mockImplementation(() => {});

    const at = (since: number) => opened(`/api/rooms/${ROOM}/group-talk?since=${since}&talk=${TALK}`, tester);
    const ready = async (since: number) => {
      const one = at(since);

      await until(() => one.heard.some((event) => event.type === "ready"));

      return one;
    };
    const first = await ready(4000);
    const next = await ready(4001);

    expect(await first.closed).toBe(4001);
    expect(await at(4000).closed).toBe(4001);

    const from = calls.length;

    next.socket.terminate();
    await until(() => calls.slice(from).some((call) => call.method === "DELETE"));
    expect(calls.slice(from).find((call) => call.method === "DELETE")!.body).toMatchObject({ lost: true });
  });

  test("of another account's supervisor is refused as the receiver refuses it", async () => {
    globals.getRouterParam = (event: { params: Record<string, string> }, name: string) => event.params[name];
    globals.signedInUser = async () => ({ id: 1, name: "tester", administrator: true });
    const change = standInHandler((await import("../../../apps/web/server/api/rooms/[chatId]/group-talks/[talkId]/seats/[seatId].put")).default);

    await expect(change({ params: { chatId: String(ROOM), talkId: String(TALK), seatId: "9" }, body: { removed: true }, context: {} })).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe("another server's connection into a talk", () => {
  test("is closed where the receiver knows no such ticket, and carries no credential of this server's", async () => {
    const from = sockets.length;

    expect(await opened(`/api/federation/v1/talks/${TALK}/stream/spent`, null).closed).not.toBe(1000);
    expect(sockets.slice(from)).toEqual([{ path: `/federation/v1/talks/${TALK}/stream/spent`, authorization: null }]);
  });
});

describe("a talk link", () => {
  const cookies: { name: string; value: string; options: Record<string, unknown> }[] = [];

  globals.carriesSession = () => false;
  globals.getCookie = () => undefined;
  globals.setCookie = (_event: unknown, name: string, value: string, options: Record<string, unknown>) => void cookies.push({ name, value, options });
  globals.getRequestURL = () => new URL("https://console.invalid/");

  const sit = async (token: string) => {
    globals.getRouterParam = (event: { params: Record<string, string> }, name: string) => event.params[name];
    const route = standInHandler((await import("../../../apps/web/server/api/talk-links/[token]/seats.post")).default);

    return await route({ params: { token }, body: { name: "Gil" }, context: {} });
  };

  test("lets nobody in where its value is wrong or it was closed", async () => {
    await expect(sit("ab")).rejects.toMatchObject({ statusCode: 404 });
    await expect(sit(CLOSED)).rejects.toMatchObject({ statusCode: 404 });
    expect(cookies).toEqual([]);
  });

  test("passes a member's and a guest's own seat deafened to the receiver, and no value that is not a boolean", async () => {
    using _info = spyOn(console, "info").mockImplementation(() => {});

    globals.signedInUser = async () => ({ id: 1, name: "tester", administrator: true });
    await sit(TOKEN);
    const held = cookies.at(-1)!.value;
    globals.getCookie = () => held;

    const own = standInHandler((await import("../../../apps/web/server/api/rooms/[chatId]/group-talks/[talkId]/seats/[seatId].put")).default);
    const linked = standInHandler((await import("../../../apps/web/server/api/talk-links/[token]/seat.put")).default);
    const roads = [
      { put: own, params: { chatId: String(ROOM), talkId: String(TALK), seatId: "1" }, path: `/rooms/${ROOM}/group-talks/${TALK}/seats/1` },
      { put: linked, params: { token: TOKEN }, path: `/talk-links/${TOKEN}/seats/3` }
    ];

    for (const { put, params, path } of roads) {
      await put({ params, body: { deafened: true }, context: {} });
      expect(calls.at(-1)).toMatchObject({ method: "PUT", path, body: { deafened: true } });
      await put({ params, body: { deafened: "true" }, context: {} });
      expect(calls.at(-1)).toMatchObject({ method: "PUT", path });
      expect(calls.at(-1)!.body).not.toHaveProperty("deafened");
    }

    globals.getCookie = () => undefined;
  });

  test("keeps the guest's secret in a cookie sent to the link's routes alone, which opens the guest's seat", async () => {

    using _info = spyOn(console, "info").mockImplementation(() => {});

    baseURL = "/bmo/";
    expect(JSON.stringify(await sit(TOKEN))).not.toContain("the-seat-secret");
    expect(cookies.at(-1)!.options).toMatchObject({ path: `/bmo/api/talk-links/${TOKEN}`, httpOnly: true, sameSite: "lax", secure: true });

    const held = `talk-seat=${encodeURIComponent(cookies.at(-1)!.value)}`;
    // The link is the tester's, whose own talk a guest of it leaves standing.
    const own = opened(`/api/rooms/${ROOM}/group-talk?since=5000&talk=${TALK}`, tester);

    await until(() => own.heard.some((event) => event.type === "ready"));

    const { socket, heard } = opened(`/api/talk-links/${TOKEN}/sound?since=1000`, held);

    await until(() => heard.some((event) => event.type === "ready"));
    socket.send(samples(5, 6));
    hearing.socket!.send(told(0, 2));
    await until(() => heard.some((event) => event.type === "part"));
    expect(own.socket.readyState).toBe(WebSocket.OPEN);
    own.socket.close(1000);
    expect(calls.find((call) => call.path.endsWith("/seats/3/parts"))?.secret).toBe("the-seat-secret");
    // Left while its socket is open, whose own leaving may reach the receiver first.
    const leave = standInHandler((await import("../../../apps/web/server/api/talk-links/[token]/seat.delete")).default);

    globals.getCookie = () => cookies.at(-1)!.value;
    expect(await leave({ params: { token: TOKEN }, context: {} })).toEqual({ ok: true });
    await until(() => calls.filter((call) => call.method === "DELETE" && call.path === `/talk-links/${TOKEN}/seats/3`).length === 2);
    globals.getCookie = () => undefined;

    // With no cookie the link's socket opens nothing.
    using _warn = spyOn(console, "warn").mockImplementation(() => {});

    expect(await opened(`/api/talk-links/${TOKEN}/sound?since=1000`, null).closed).toBe(1008);
  });

  test("has its offer of a connection over UDP, a member's alike, carried to its own seat and answered there alone", async () => {
    using _info = spyOn(console, "info").mockImplementation(() => {});

    await sit(TOKEN);

    const seats = [
      // Later than every talk above, which an account's newest one closes.
      { socket: opened(`/api/rooms/${ROOM}/group-talk?since=9000&talk=${TALK}`, tester), path: `/rooms/${ROOM}/group-talks/${TALK}/seats/1/sound` },
      { socket: opened(`/api/talk-links/${TOKEN}/sound?since=9000`, `talk-seat=${encodeURIComponent(cookies.at(-1)!.value)}`), path: `/talk-links/${TOKEN}/seats/3/sound` }
    ];

    for (const { socket, path } of seats) {
      await until(() => socket.heard.some((event) => event.type === "udp" && event.udp === "ready"));
      socket.socket.send(JSON.stringify({ type: "udp", udp: "offer", sdp: `from ${path}` }));
      await until(() => socket.heard.some((event) => event.udp === "answer"));
      expect(socket.heard.filter((event) => event.udp === "answer")).toEqual([{ type: "udp", udp: "answer", sdp: `for ${path}` }]);
      expect(offered.filter((one) => one.word.includes("offer")).at(-1)).toEqual({ path, word: JSON.stringify({ udp: "offer", sdp: `from ${path}` }) });

      // A failure is the console's to log: the receiver is told the connection is off and nothing else.
      const words = offered.length;

      socket.socket.send(JSON.stringify({ type: "udp", udp: "failed", stage: "broke" }));
      socket.socket.send(JSON.stringify({ type: "udp", udp: "off" }));
      await until(() => offered.length > words);
      expect(offered.slice(words)).toEqual([{ path, word: JSON.stringify({ udp: "off" }) }]);
    }

    const from = calls.length;

    for (const { socket } of seats) socket.socket.close(1000);

    // Each seat is given back as its socket goes, which would otherwise count in what follows.
    await until(() => calls.slice(from).filter((call) => call.method === "DELETE").length === seats.length);
  });
});

describe("a seat left", () => {
  test("tells the receiver a leaving was chosen only where the browser says so", async () => {
    globals.getRouterParam = (event: { params: Record<string, string> }, name: string) => event.params[name];
    globals.signedInUser = async () => ({ id: 1, name: "tester", administrator: true });
    const leave = standInHandler((await import("../../../apps/web/server/api/rooms/[chatId]/group-talks/[talkId]/seats/[seatId].delete")).default);
    const from = calls.length;

    for (const body of [{ chosen: true }, { chosen: "yes" }, undefined]) await leave({ params: { chatId: String(ROOM), talkId: String(TALK), seatId: "1" }, body, context: {} });

    expect(calls.slice(from).filter((call) => call.method === "DELETE").map((call) => call.body)).toEqual([{ account: 1, chosen: true }, { account: 1 }, { account: 1 }]);
  });
});

describe("the words so far of a seat", () => {
  test("has its words so far carried to the seats, and cleared once kept unless newer ones came", async () => {
    using _info = spyOn(console, "info").mockImplementation(() => {});
    const { socket, heard } = opened(`/api/rooms/${ROOM}/group-talk?since=9000&talk=${TALK}`, tester);
    const partial = (text: string): void => hearing.socket!.send(JSON.stringify({ type: "partial", text }));
    const said = (): unknown[] => notes.map((note) => (JSON.parse(note) as { words: unknown }).words);

    await until(() => heard.some((event) => event.type === "ready") && seatSockets.size > 0);
    await Bun.sleep(50);
    socket.send(samples(1, 2, 3, 4));
    notes.length = 0;

    partial("good");
    hearing.socket!.send(told(0, 2));
    await until(() => said().length === 2);
    expect(said()).toEqual(["good", ""]);

    let release = (): void => {};

    holding = new Promise((done) => (release = done));
    notes.length = 0;
    partial("first");

    const posted = parts.length;

    hearing.socket!.send(told(2, 4));
    await until(() => parts.length > posted);
    partial("second");
    await until(() => said().length === 2);
    release();
    holding = null;
    await until(() => heard.filter((event) => event.type === "part").length === 2);
    expect(said()).toEqual(["first", "second"]);
    // Its own words come back by the seats alone.
    expect(heard.some((event) => event.type === "partial")).toBe(false);

    // Notes of the receiver's: one of a kind not known here, and another seat's words.
    for (const open of seatSockets) {
      open.send(JSON.stringify({ later: true }));
      open.send(JSON.stringify({ seat: 2, words: "from there" }));
    }

    await until(() => heard.some((event) => event.type === "seat-words"));
    expect(heard.filter((event) => event.type === "seat-words")).toEqual([{ type: "seat-words", seat: 2, text: "from there" }]);
    expect(heard.some((event) => event.type === "standing" || event.type === "failed")).toBe(false);
    socket.close(1000);
    await until(() => seatSockets.size === 0);
  });
});

describe("a talk link looked up", () => {
  const look = async (token: string) => {
    globals.getRouterParam = (event: { params: Record<string, string> }, name: string) => event.params[name];
    const route = standInHandler((await import("../../../apps/web/server/api/talk-links/[token]/index.get")).default);

    return await route({ params: { token }, context: {} });
  };

  test("is refused by the code that says it is closed, which a failing receiver never gives", async () => {
    await expect(look(CLOSED)).rejects.toMatchObject({ statusCode: 404, data: { code: "no-link" } });

    const failed = (await look(FAILING).catch((error: unknown) => error)) as { statusCode: number; data?: { code?: unknown } };

    expect(failed.statusCode).toBeGreaterThanOrEqual(500);
    expect(["no-link", "no-talk"]).not.toContain(failed.data?.code);
  });
});
