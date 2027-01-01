import { describe, expect, test } from "bun:test";

import { globalsRestoredAfter } from "../../support/globals";
import { failureWords, GroupTalkSession, linkMovedTalk, MARK_LOOK_MS } from "../../../apps/web/app/domain/group-talk-room";
import { AS_SENT } from "../../../apps/web/app/domain/talk-hearing";
import { SEAT_REPLACED } from "../../../apps/web/shared/live-talk";
import { talkLinkIn } from "../../../apps/web/shared/talk-link";
import { udpSound } from "../../../apps/web/app/domain/udp-sound";
import { track, udpStandIn } from "../udp-peer";

import type { GroupDeps, GroupTalkState } from "../../../apps/web/app/domain/group-talk-room";
import type { TalkSocket } from "../../../apps/web/app/domain/live-link";
import type { EarHandlers } from "../../../apps/web/app/domain/live-talk";
import type { Hearing } from "../../../apps/web/app/domain/talk-hearing";
import type { GroupSeat } from "../../../apps/web/shared/live-talk";

// A seat of a talk of several as the browser holds it (docs/web.md, 「The talk of several」).

const TALK = 5;

function session(kept = new Map<string, Hearing>()) {
  const sockets: (TalkSocket & { url: { since: number; at: number }; sent: unknown[]; closed: boolean })[] = [];
  const waits: (() => void)[] = [];
  const states: GroupTalkState[] = [];
  const failures: string[] = [];
  const left: [seat: number, chosen: boolean][] = [];
  const changes: object[] = [];
  const levels = new Map<number, number>();
  const frames: ArrayBuffer[] = [];
  const silenced: boolean[] = [];
  let talkNow: GroupSeat[] = seats;
  let ears: EarHandlers;
  const looks: (() => void)[] = [];
  // What the mixer answers of the others' sound.
  const others = { speaking: new Set<number>(), loud: false };
  const asked: boolean[] = [];
  // Each opening of the device, held back while `holding` until let through.
  const devices: { closed: boolean; handlers: EarHandlers }[] = [];
  const opens: (() => void)[] = [];
  const gate = { holding: false };
  const clock = { now: 1_000 };
  const marks: [number, boolean][] = [];
  const udp = udpStandIn();
  const microphone = track();

  const deps: GroupDeps = {
    open: async (handlers) => {
      const device = { closed: false, handlers };

      ears = handlers;
      devices.push(device);
      if (gate.holding) await new Promise<void>((done) => opens.push(done));

      return { ears: { close: () => void (device.closed = true), speaking: (on) => void asked.push(on) }, mixer: { frame: (data) => void frames.push(data), level: (seat, gain) => void levels.set(seat, gain), silence: (on) => void silenced.push(on), drop: () => {}, voiced: (seat, on) => void marks.push([seat, on]), wake: () => {}, close: () => {}, speaking: () => others.speaking, loud: () => others.loud }, udp: (say, stood) => udpSound({ ...udp.browser, track: microphone, lines: 8, jitterMs: 0, play: () => ({ stop: () => {}, level: () => {} }), say, stood }) };
    },
    road: {
      socket: (_talkId, since, at) => {
        const socket = { url: { since, at }, sent: [] as unknown[], closed: false, send: (data: unknown) => void socket.sent.push(data), close: () => void (socket.closed = true), onopen: null, onmessage: null, onclose: null } as (typeof sockets)[number];

        sockets.push(socket);

        return socket;
      },
      change: async (_talkId, seat, change) => {
        changes.push(change);
        talkNow = talkNow.map((one) => (one.seat === seat ? { ...one, ...change } : one));

        return { talkId: TALK, seats: talkNow };
      },
      leave: async (_talkId, seat, chosen) => void left.push([seat, chosen])
    },
    kept: { read: (person) => kept.get(person) ?? AS_SENT, keep: (person, hearing) => void kept.set(person, hearing) },
    changed: (state) => states.push(state),
    failed: (what) => failures.push(what),
    now: () => clock.now,
    after: (_ms, run) => {
      waits.push(run);

      return () => {};
    },
    every: (ms, run) => {
      if (ms === MARK_LOOK_MS) looks.push(run);

      return () => {};
    },
    page: () => ({ hidden: false, offline: false })
  };
  const talk = new GroupTalkSession(deps);
  const told = (event: object): void => sockets.at(-1)!.onmessage!({ data: JSON.stringify(event) });

  const say = (samples: Int16Array, voiced = false, sure = false): void => ears.frame(samples, voiced, sure);
  const look = (): void => looks.at(-1)!();

  return { talk, clock, marks, udp, microphone, sockets, told, waits, failures, left, micFails: () => ears.failed(new Error("gone")), others, asked, look, changes, levels, frames, silenced, devices, opens, gate, state: () => states.at(-1)!, say };
}

const seats: GroupSeat[] = [
  { seat: 1, name: "tester", muted: false, mine: true },
  { seat: 2, name: "Agent A", muted: false, mine: true }
];
const sat = { type: "seat", seat: 1, groupTalk: { talkId: TALK, seats } };
const seating = async () => ({ talkId: TALK });

describe("a seat of a talk of several in the browser", () => {
  test("is held once, and taken up again where the connection broke, with what was not yet kept", async () => {
    const { talk, sockets, told, waits, say, state, others } = session();

    await Promise.all([talk.join(seating), talk.join(seating)]);
    await talk.join(seating);
    expect(sockets.length).toBe(1);

    sockets[0]!.onopen!();
    told(sat);
    told({ type: "ready", betweenLinesMs: 800 });
    say(new Int16Array([1, 2]));
    say(new Int16Array([3, 4]));
    // The first two samples stand in a kept part.
    told({ type: "quiet", to: 2 });
    others.speaking = new Set([1]);
    told({ type: "standing", seats: [{ seat: 1, muted: false }, { seat: 2, muted: true }] });
    told({ type: "line-sound", seat: 2, messageId: 9, on: true });
    expect([...state().speaking]).toEqual([1, 2]);
    // A server dropped mid-line: its seat is gone and never says its line stopped.
    told({ type: "standing", seats: [{ seat: 1, muted: false }] });
    expect([...state().speaking]).toEqual([1]);

    sockets[0]!.onclose!({ code: 1011 });
    expect(state()).toMatchObject({ stage: "reconnecting", seat: 1, speaking: new Set() });

    waits.at(-1)!();
    sockets[1]!.onopen!();
    told(sat);
    told({ type: "ready", betweenLinesMs: 800 });

    expect(sockets[1]!.url).toEqual({ since: 1_000, at: 2 });
    expect([...new Int16Array(sockets[1]!.sent[0] as ArrayBuffer)]).toEqual([3, 4]);
    expect(state()).toMatchObject({ stage: "on", seat: 1 });
    expect(state().talk!.seats.map((one) => one.seat)).toEqual([1, 2]);
  });

  test("marks its own voice at once, telling the console ahead of the sound, and not while muted or a device is heard", async () => {
    const { talk, sockets, told, waits, say, state } = session();
    let read = 0;
    // What the standing socket was sent since the last asking: a sound's first sample, or a voice word.
    const sent = (): unknown[] => {
      const all = sockets.at(-1)!.sent.slice(read);

      read += all.length;

      return all.map((one) => (typeof one === "string" ? JSON.parse(one) : new Int16Array(one as ArrayBuffer)[0])).filter((one) => typeof one === "number" || one.type === "voiced");
    };
    const speak = (first: number): void => say(new Int16Array(512).fill(first), true, true);
    const ready = (): void => {
      told(sat);
      told({ type: "ready", betweenLinesMs: 800 });
    };

    await talk.join(seating);
    sockets[0]!.onopen!();
    ready();
    speak(1);
    speak(2);
    expect(sent()).toEqual([1, { type: "voiced", on: true }, 2]);
    expect([...state().speaking]).toEqual([1]);

    told({ type: "group-talk", groupTalk: { talkId: TALK, seats: [{ ...seats[0]!, muted: true }, seats[1]!] } });
    expect(sent()).toEqual([{ type: "voiced", on: false }]);
    expect([...state().speaking]).toEqual([]);
    told({ type: "group-talk", groupTalk: { talkId: TALK, seats } });
    expect(sent()).toEqual([{ type: "voiced", on: true }]);

    told({ type: "background", on: true });
    expect(sent()).toEqual([{ type: "voiced", on: false }]);
    told({ type: "speaking", on: true });
    expect(sent()).toEqual([{ type: "voiced", on: true }]);
    told({ type: "background", on: false });

    // Nothing is said to a broken connection; the next one is told anew.
    sockets[0]!.onclose!({ code: 1011 });
    speak(3);
    waits.at(-1)!();
    read = 0;
    sockets[1]!.onopen!();
    expect(sent().filter((one) => typeof one !== "number")).toEqual([]);
    ready();
    expect(sent()).toEqual([{ type: "voiced", on: true }]);

    talk.leave(true);
    expect(sent()).toEqual([{ type: "voiced", on: false }, 0]);
  });

  test("asks more of a voice beginning while others sound here", async () => {
    const { talk, sockets, told, others, asked, look, state } = session();

    await talk.join(seating);
    sockets[0]!.onopen!();
    told(sat);
    told({ type: "ready", betweenLinesMs: 800 });
    others.speaking = new Set([2]);
    others.loud = true;
    look();
    look();
    expect([asked, [...state().speaking]]).toEqual([[true], [2]]);

    others.speaking = new Set();
    others.loud = false;
    look();
    told({ type: "line-sound", seat: 2, messageId: 9, on: true });
    told({ type: "line-sound", seat: 2, messageId: 9, on: false });
    expect([asked, [...state().speaking]]).toEqual([[true, false, true, false], []]);
  });

  test("keeps its socket for what was just said before it is given up", async () => {
    const { talk, sockets, told, say, left } = session();

    await talk.join(async () => ({ talkId: TALK, seat: 1 }));
    sockets[0]!.onopen!();
    say(new Int16Array([1]), true);
    told({ type: "speaking", on: true });
    talk.leave(true);
    expect([sockets[0]!.closed, left.length]).toEqual([false, 0]);

    told({ type: "speaking", on: false });
    told({ type: "speaking", on: true });
    told({ type: "speaking", on: false });
    expect([sockets[0]!.closed, left]).toEqual([true, [[1, true]]]);
  });

  test("is left alone by a screen another one took the talk from, and given up though left while being taken", async () => {
    const { talk, sockets, left } = session();

    await talk.join(async () => ({ talkId: TALK, seat: 1 }));
    talk.drop();
    expect([sockets[0]!.closed, left.length]).toEqual([true, 0]);

    let answer = (_seating: { talkId: number; seat: number }): void => {};
    const joining = talk.join(() => new Promise((done) => (answer = done)));

    talk.leave(true);
    answer({ talkId: TALK, seat: 1 });
    await joining;
    expect([sockets.length, left]).toEqual([1, [[1, true]]]);
  });

  test("is not asked for again once another screen took it, and is given up on leaving", async () => {
    const { talk, sockets, told, waits, failures, left, state } = session();

    await talk.join(seating);
    told(sat);
    sockets[0]!.onclose!({ code: SEAT_REPLACED });

    expect(waits.length).toBe(0);
    expect(failures).toEqual(["lost"]);
    expect(state().stage).toBe("off");

    await talk.join(seating);
    told(sat);
    talk.leave(true);

    expect(left).toEqual([[1, true]]);
    expect(sockets[1]!.closed).toBe(true);
    expect(state().stage).toBe("off");
  });

  test("is not given up by choice where the microphone failed", async () => {
    const { talk, sockets, told, micFails, left, failures } = session();

    await talk.join(seating);
    sockets[0]!.onopen!();
    told(sat);
    micFails();

    expect([left, failures]).toEqual([[[1, false]], ["mic"]]);
  });

  test("hears a seat as its reader set it, telling no server, and so in the next talk", async () => {
    const kept = new Map<string, Hearing>();
    const first = session(kept);

    await first.talk.join(seating);
    first.told(sat);
    first.talk.hear(2, { volume: 150 });
    expect([first.levels.get(2), first.levels.get(1)]).toEqual([1.5, 1]);
    first.talk.hear(2, { muted: true });
    expect([first.levels.get(2), first.changes]).toEqual([0, []]);
    first.talk.leave(true);

    const next = session(kept);

    await next.talk.join(seating);
    next.told(sat);
    expect(next.state().hearing.get(2)).toEqual({ volume: 150, muted: true });
    expect(next.levels.get(2)).toBe(0);
  });

  test("hears nobody while deafened, and has its microphone as before once undone", async () => {
    const { talk, sockets, told, changes, levels, frames, silenced, state } = session();

    await talk.join(seating);
    told(sat);
    await talk.deafen(true);
    sockets[0]!.onmessage!({ data: new ArrayBuffer(16) });
    // Its frames still reach the mixer, which marks who speaks.
    expect([[...levels.values()], silenced.at(-1), frames.length]).toEqual([[0, 0], true, 1]);

    await talk.deafen(false);
    expect([[...levels.values()], silenced.at(-1)]).toEqual([[1, 1], false]);
    expect(changes).toEqual([
      { muted: true, deafened: true },
      { muted: false, deafened: false }
    ]);

    // Muted beforehand, it stays muted; opening the microphone ends the deafening.
    await talk.change(1, { muted: true });
    await talk.deafen(true);
    await talk.deafen(false);
    expect(changes.at(-1)).toEqual({ muted: true, deafened: false });
    await talk.deafen(true);
    await talk.change(1, { muted: false });
    expect(changes.at(-1)).toEqual({ muted: false, deafened: false });

    // What the receiver says of the seat decides, from whichever screen it was asked.
    told({ type: "standing", seats: [{ seat: 1, muted: true, deafened: true }, { seat: 2, muted: false }] });
    expect([state().talk!.seats[0]!.deafened, levels.get(2)]).toEqual([true, 0]);
  });

  test("opens the devices again on its own socket, keeping only the last one asked for and every level", async () => {
    const { talk, sockets, told, devices, opens, gate, levels, failures, left } = session();

    await talk.join(seating);
    told(sat);
    talk.hear(2, { volume: 50 });
    // What the next mixer is told from here.
    levels.clear();
    gate.holding = true;

    const first = talk.reopen();
    const second = talk.reopen();

    // The one in use is let go at once, and one that is closed no longer fails the talk.
    expect(devices[0]!.closed).toBe(true);
    devices[0]!.handlers.failed(new Error("gone"));
    opens[1]!();
    await second;
    opens[0]!();
    await first;

    expect(devices.map((one) => one.closed)).toEqual([true, true, false]);
    expect([levels.get(2), sockets.length, sockets[0]!.closed, failures, left]).toEqual([0.5, 1, false, [], []]);
  });

  test("closes a device that opens after the seat was left", async () => {
    const { talk, told, devices, opens, gate } = session();

    await talk.join(seating);
    told(sat);
    gate.holding = true;

    const opening = talk.reopen();

    talk.leave(true);
    opens[0]!();
    await opening;

    expect(devices.map((one) => one.closed)).toEqual([true, true]);
  });

  test("tells a device opened anew that others are sounding", async () => {
    const { talk, told, others, asked, look } = session();

    await talk.join(seating);
    told(sat);
    others.loud = true;
    look();
    await talk.reopen();

    expect(asked).toEqual([true, true]);
  });

  test("marks the seat that cannot answer as the standing word says, and clears it", async () => {
    const { talk, sockets, told, state } = session();

    await talk.join(seating);
    sockets[0]!.onopen!();
    told(sat);
    told({ type: "standing", seats: [{ seat: 1, muted: false }, { seat: 2, muted: false, unable: true }] });
    expect(state().talk!.seats.map((one) => one.unable)).toEqual([false, true]);

    told({ type: "standing", seats: [{ seat: 1, muted: false }, { seat: 2, muted: false }] });
    expect(state().talk!.seats.map((one) => one.unable)).toEqual([false, false]);
  });
});

describe("a talk of another server joined by its link", () => {
  globalsRestoredAfter(["fetch", "$fetch", "useRuntimeConfig"]);

  const link = talkLinkIn(`https://talk.example.test/bmo/talk/${"5a".repeat(32)}`)!;

  test("takes a fresh code at each asking and joins here by it, or says why none was had", async () => {
    const codes = [Response.json({ code: "code-a" }), Response.json({ message: "refused-a" }, { status: 409 }), new Response("old"), Response.json({ code: "code-b" })];
    const joinedBy: unknown[] = [];

    Object.assign(globalThis, {
      fetch: async () => codes.shift()!,
      useRuntimeConfig: () => ({ app: { baseURL: "/" } }),
      $fetch: async (_path: string, options: { body: unknown }) => {
        joinedBy.push(options.body);

        return { chatId: -5, seat: 1, groupTalk: { talkId: TALK, seats: [] } };
      }
    });

    const seat = linkMovedTalk(link, "unread-a");

    expect((await seat()).chatId).toBe(-5);
    await expect(seat()).rejects.toMatchObject({ data: { message: "refused-a" } });
    await expect(seat()).rejects.toMatchObject({ data: { message: "unread-a" } });
    await seat();
    expect(joinedBy).toEqual([{ code: "code-a" }, { code: "code-b" }]);
  });
});

describe("the words so far of each seat in the browser", () => {
  test("holds what each seat is saying until its line stands, and none of it once the talk is over or taken up again", async () => {
    const { talk, sockets, told, waits, state } = session();
    const said = () => [...state().words].map(([seat, { text }]) => [seat, text]);
    const words = (seat: number, text: string) => told({ type: "seat-words", seat, text });

    await talk.join(seating);
    sockets[0]!.onopen!();
    told(sat);
    words(1, "one");
    words(2, "two");
    words(1, "one more");
    expect(said()).toEqual([[1, "one more"], [2, "two"]]);

    // Cleared before its line came: it stands until the line does.
    words(1, "");
    expect(said()).toEqual([[1, "one more"], [2, "two"]]);
    talk.lineKept(1);
    expect(said()).toEqual([[2, "two"]]);

    // The line came first.
    talk.lineKept(2);
    words(2, "");
    expect(said()).toEqual([]);

    // No line comes; the old wait does not take newer words.
    words(1, "three");
    words(1, "");
    const late = waits.at(-1)!;
    words(1, "four");
    late();
    expect(said()).toEqual([[1, "four"]]);
    words(1, "");
    waits.at(-1)!();
    expect(said()).toEqual([]);

    words(2, "five");
    sockets[0]!.onclose!({ code: 1011 });
    expect(said()).toEqual([]);
    waits.at(-1)!();
    words(2, "six");
    talk.leave(true);
    expect(said()).toEqual([]);
  });
});

describe("why a seat was not had", () => {
  const said = (error: object, outside: boolean) => failureWords((key) => key, "seat", error, outside);
  const refusal = (statusCode: number | undefined) => ({ statusCode, data: { message: "refused-a" } });

  test("is that the talk could not be reached, to one from outside, where a server failed or gave no answer", () => {
    for (const error of [refusal(503), refusal(502), new Error("no answer")]) expect(said(error, true)).toBe("room.error.talk_join_unchecked");
  });

  test("stays the refusal's sentence below 500, and from inside a room", () => {
    for (const error of [refusal(409), refusal(undefined)]) expect(said(error, true)).toBe("refused-a");
    expect(said(refusal(503), false)).toBe("refused-a");
  });
});

describe("where a supervisor's line has sounded to, in the browser", () => {
  async function seated() {
    const t = session();

    await t.talk.join(seating);
    t.sockets[0]!.onopen!();
    t.told(sat);
    t.told({ type: "ready", betweenLinesMs: 800 });

    return {
      ...t,
      note: (messageId: string, on: boolean, more: object = {}) => t.told({ type: "line-sound", seat: 2, messageId, on, ...more }),
      place: (messageId: string) => t.state().spoken.get(messageId)!.place(),
      pass: (ms: number) => (t.clock.now += ms)
    };
  }

  test("goes on by the clock a little past what was told, and stops whole or cut as told", async () => {
    const { note, place, pass } = await seated();

    note("9", true, { atMs: 1_000, ofMs: null });
    pass(5_000);
    expect(place("9")).toEqual({ seconds: 2.5, of: null, made: 1, state: "saying" });
    note("9", true, { atMs: 3_000, ofMs: 3_500 });
    pass(1_000);
    expect(place("9").seconds).toBe(3.5);
    note("9", false, { atMs: 3_500, ofMs: 3_500, whole: true });
    expect(place("9").state).toBe("whole");

    note("10", true, { atMs: 0, ofMs: null });
    note("10", false, { atMs: 800, ofMs: null, whole: false });
    pass(1_000);
    expect(place("10")).toMatchObject({ seconds: 0.8, state: "cut" });
  });

  test("goes by the clock from its start where no place is told, and stands where its stop came", async () => {
    const { note, place, pass } = await seated();

    note("9", true);
    pass(4_000);
    expect(place("9")).toEqual({ seconds: 4, of: null, made: null, state: "saying" });
    note("9", false, { whole: false });
    pass(1_000);
    expect(place("9")).toMatchObject({ seconds: 4, state: "cut" });
  });

  test("stands while the connection is broken and goes on as it is told of again, cut once its seat is gone or says another", async () => {
    const { note, place, pass, sockets, told, waits, state } = await seated();

    note("9", true);
    pass(2_000);
    sockets[0]!.onclose!({ code: 1011 });
    pass(9_000);
    expect([place("9").seconds, state().spoken.get("9")!.sounding]).toEqual([2, false]);

    waits.at(-1)!();
    sockets[1]!.onopen!();
    told(sat);
    told({ type: "ready", betweenLinesMs: 800 });
    note("9", true);
    pass(1_000);
    expect(place("9").seconds).toBe(3);

    note("10", true, { atMs: 0, ofMs: null });
    expect(place("9").state).toBe("cut");
    told({ type: "standing", seats: [{ seat: 1, muted: false }] });
    expect(place("10").state).toBe("cut");
  });
});

describe("a talk of several over UDP", () => {
  test("silences the line of its connection over UDP while muted, and closes it as the seat is left", async () => {
    const { talk, sockets, told, udp, microphone, marks, state } = session();

    await talk.join(seating);
    sockets[0]!.onopen!();
    told(sat);
    told({ type: "udp", udp: "ready", stun: [] });
    expect(udp.peers.length).toBe(1);
    udp.peers[0]!.becomes("connected");
    expect(state().road).toBe("udp");
    udp.peers[0]!.becomes("failed");
    expect(state().road).toBe("websocket");
    told({ type: "standing", seats: [{ seat: 1, muted: true }, { seat: 2, muted: false }], speaking: [] });
    expect(microphone.enabled).toBe(false);
    told({ type: "standing", seats: [{ seat: 1, muted: false }, { seat: 2, muted: true }], speaking: [] });
    expect(microphone.enabled).toBe(true);
    told({ type: "seat-voiced", seat: 2, on: true });
    expect(marks.slice(-1)).toEqual([[2, true]]);
    talk.leave(false);
    // A failed connection is closed once its statistics are read.
    await new Promise((done) => setImmediate(done));
    expect([udp.peers[0]!.closed, microphone.stopped]).toEqual([true, true]);
  });
});
