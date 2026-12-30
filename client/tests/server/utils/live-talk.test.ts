import { describe, expect, spyOn, test } from "bun:test";

import SCRIPTS from "../../fixtures/server/utils/live-talk.test.scripts.json";

import { Sentences } from "../../../apps/web/server/utils/live-talk";
import { keepAttachments, SPEECH_SLOT } from "../../../apps/web/server/utils/slots";
import { globalsRestoredAfter } from "../../support/globals";
import { asked, routeOf } from "../../support/nitro";
import { answer, standIn, standInSlot } from "../../support/units";

import type { LiveTalkLine } from "../../../apps/web/shared/live-talk";

// A live talk's routes (docs/web.md, 「Live talk」): a message said in the voice sentence by sentence, what is refused
// before anything is sent on, and the talk's word on its microphone.

const ROOM = -32;
const OWNER = 7;

let supervisor: Record<string, unknown> = { name: "agent-a", ownerAccount: OWNER, voice: "voice-a", liveOn: true, liveSilenceMs: 300, livePatienceMs: 1200 };
// Set, a speech stream is refused with this code.
let unsaid: string | null = null;
// What the receiver answers when asked the words of a message; where it is null, it refuses.
let worded: { text: string; language: string | null } | null = null;
// Set, the receiver refuses the words as not settled.
let undecided = false;
// The sound each sentence is answered with, by its words.
const sounds: Record<string, number[]> = {};

const receiver = standIn("RECEIVER", (one) => {
  const path = one.path.split("?")[0] ?? "";

  if (path === `/rooms/${ROOM}`) return answer({ id: ROOM, title: null, privateOf: OWNER, sealed: false });
  if (path === `/rooms/${ROOM}/own-room`) return answer({ supervisor: null });
  if (path === `/rooms/${ROOM}/messages/51/spoken-words` && undecided) return answer({ code: "undecided", error: "Not settled." }, 502);
  if (path === `/rooms/${ROOM}/messages/51/spoken-words` && worded !== null) return answer(worded);
  if (path === `/rooms/${ROOM}/answerers`) return answer({ default: "agent-a", items: [], more: false, voice: "agent-a" });
  if (path === `/rooms/${ROOM}/messages/51`) return answer({ id: 51, agentName: "agent-a", files: [], text: "The first one. The second one." });
  if (path === `/rooms/${ROOM}/messages/53`) return answer({ id: 53, agentName: "agent-a", files: [], text: "[voice]", transcript: "The first one." });
  if (path === `/rooms/${ROOM}/messages/58`) return answer({ id: 58, agentName: "agent-a", files: [], kind: "live-taken-back", text: "The first one." });
  if (path === `/rooms/${ROOM}/messages/52`) return answer({ id: 52, agentName: "agent-b", files: [], text: "The first one." });
  if (path === `/rooms/${ROOM}/messages/55`) return answer({ id: 55, agentName: "agent-a", files: [], text: "Unread one. Unread two." });
  if (path === `/rooms/${ROOM}/messages/56`) return answer({ id: 56, agentName: "agent-a", files: [], text: "Unread one. The first one. 🎉" });
  if (path === `/rooms/${ROOM}/messages/57`) return answer({ id: 57, agentName: "agent-a", files: [], text: "The first one. Item 12. The second one." });
  if (path === `/rooms/${ROOM}/messages/54`) return answer({ id: 54, agentName: "agent-a", files: [], fileState: "gathering", text: "[Voice] The first one." });

  return answer({ code: "failed", error: "Not served here." }, 500);
});

standIn("AGENCY", (one) => answer(one.path.split("?")[0] === "/supervisors" ? { items: [supervisor], more: false } : {}));

const voice = standInSlot("receiver/speech", (one) => {
  if (one.path.split("?")[0] === "/voices/voice-a/waiting-sounds") return answer({ items: ["one"], more: false });
  if (one.path === "/voices/voice-a/waiting-sounds/one") return new Response(new Uint8Array([7, 0]), { headers: { "content-type": "audio/wav" } });
  if (one.path.startsWith("/voices/")) return answer({ code: "not-found", error: "No." }, 404);
  if (unsaid !== null) return answer({ code: unsaid, error: "No." }, 502);

  if (one.body?.text === "Item 12.") return answer({ code: "spoken-needed", error: "Write it out." }, 422);

  const sound = sounds[String(one.body?.text)];

  if (sound === undefined) return answer({ code: "bad-request", error: "Nothing to say." }, 400);

  return new Response(new Uint8Array(sound), { headers: { "content-type": "audio/pcm", "speech-timing": '{"device":"card"}' } });
}, { headers: true });

const globals: Record<string, unknown> = globalThis;

globalsRestoredAfter(["requireReadableRoom", "requireUserSession", "signedInUser", "createError"]);
globals.requireUserSession = async () => ({ user: { name: "tester", id: OWNER }, sid: "bmo.sid=tester" });
globals.signedInUser = async () => ({ id: OWNER, name: "tester", administrator: false });
globals.requireReadableRoom = async () => undefined;

const speechRoute = await routeOf<Response>(import("../../../apps/web/server/api/rooms/[chatId]/live-speech.post"));
const waitingListRoute = await routeOf<string[]>(import("../../../apps/web/server/api/rooms/[chatId]/waiting-sounds.get"));
const waitingRoute = await routeOf<Response>(import("../../../apps/web/server/api/rooms/[chatId]/waiting-sounds/[name].get"));
const microphoneRoute = await routeOf<null>(import("../../../apps/web/server/api/rooms/[chatId]/live-microphone.post"));

const room = { params: { chatId: String(ROOM) }, context: { readableRooms: new Set([ROOM]) } };

async function lines(response: unknown): Promise<LiveTalkLine[]> {
  const text = await (response as Response).text();

  return text.split("\n").filter((line) => line !== "").map((line) => JSON.parse(line) as LiveTalkLine);
}

const spoken = (found: LiveTalkLine[]) => found.flatMap((line) => (line.type === "sentence" ? [line.text] : []));

describe("a talk's word on its microphone", () => {
  async function told(body: unknown, context = room.context) {
    const logged: string[] = [];
    const info = spyOn(console, "info").mockImplementation((line: string) => void logged.push(line));

    try {
      return { status: (await asked(microphoneRoute, { ...room, context, body })).status, logged };
    } finally {
      info.mockRestore();
    }
  }

  test("is logged as one line of the named fields, each cut short", async () => {
    const { logged } = await told({ stage: "failed", error: `NotReadableError\nforged ${"e".repeat(300)}`, peak: 0.5, silence: null, label: { nested: "x" }, other: "x" });

    expect(logged).toEqual([`room ${ROOM}: a live talk's microphone: ${JSON.stringify({ stage: "failed", error: `NotReadableError\nforged ${"e".repeat(300)}`.slice(0, 200), peak: 0.5, silence: null })}`]);
    expect(logged[0]).not.toContain("\n");
  });

  test("of a room the reader may not write in is refused and not logged", async () => {
    const found = await told({ stage: "opened" }, { readableRooms: new Set<number>() });

    expect(found.status).toBe(404);
    expect(found.logged).toEqual([]);
  });
});

describe("a talk with speech services chosen", () => {
  const chosen = async (with_: Record<string, unknown>, run: () => Promise<void>) => {
    const held = supervisor;

    supervisor = { ...supervisor, ...with_ };
    voice.asked.length = 0;
    receiver.asked.length = 0;

    try {
      await run();
    } finally {
      supervisor = held;
      unsaid = null;
    }
  };

  test("is said by them for the speaker, with no voice of the agent's own", async () => {
    sounds["The first one."] = [1, 0];

    await chosen({ voice: "", liveVoice: 4 }, async () => {
      const found = await lines((await asked(speechRoute, { ...room, body: { messageId: "51" } })).answer);

      expect(voice.asked[0]!.body).toEqual({ text: "The first one.", service: 4, passage: expect.any(String) });
      expect(voice.asked[0]!.headers?.["owner-key"]).toBe(String(OWNER));
      expect(found.at(-1)).toEqual({ type: "ended", answerId: null, handed: false });
    });
  });

  test("says why one did not hear or say it", async () => {
    await chosen({ liveVoice: 4 }, async () => {
      unsaid = "service-key-refused";

      expect((await lines((await asked(speechRoute, { ...room, body: { messageId: "51" } })).answer)).at(-1)).toEqual({ type: "failed", code: "voice", handed: false, answerId: null, reason: "service-key-refused" });
      expect(voice.asked[0]!.body).toMatchObject({ voiceName: "voice-a", service: 4 });
    });
  });
});

describe("a handed turn's answer said", () => {
  const message = (messageId: string) => ({ ...room, body: { messageId } });

  test("is said sentence by sentence, in order", async () => {
    sounds["The first one."] = [1, 0];
    sounds["The second one."] = [2, 0];
    voice.asked.length = 0;

    const found = await lines((await asked(speechRoute, message("51"))).answer);

    expect(spoken(found)).toEqual(["The first one.", "The second one."]);
    expect(voice.asked.map((one) => one.body?.text)).toEqual(["The first one.", "The second one."]);
    expect(found.at(-1)).toEqual({ type: "ended", answerId: null, handed: false });
  });

  test("goes out under one passage, and another one when said again", async () => {
    sounds["The first one."] = [1, 0];
    sounds["The second one."] = [2, 0];
    voice.asked.length = 0;

    await lines((await asked(speechRoute, message("51"))).answer);
    await lines((await asked(speechRoute, message("51"))).answer);

    const [first, second, again, last] = voice.asked.map((one) => one.body?.passage);

    expect(first).toMatch(/^.{1,64}$/);
    expect(second).toBe(first);
    expect(again).not.toBe(first);
    expect(last).toBe(again);
  });

  test("that the engine cannot read at all fails with its code", async () => {
    const found = await lines((await asked(speechRoute, message("55"))).answer);

    expect(found).toEqual([{ type: "failed", code: "voice", handed: false, answerId: null, reason: "bad-request" }]);
  });

  test("goes on past a sentence refused, and never asks for a picture alone", async () => {
    sounds["The first one."] = [1, 0];
    voice.asked.length = 0;

    const found = await lines((await asked(speechRoute, message("56"))).answer);

    expect(voice.asked.map((one) => one.body?.text)).toEqual(["Unread one.", "The first one."]);
    expect(spoken(found)).toEqual(["The first one."]);
    expect(found.at(-1)).toEqual({ type: "ended", answerId: null, handed: false });
  });

  test("goes on past a sentence that must be written out", async () => {
    sounds["The first one."] = [1, 0];
    sounds["The second one."] = [2, 0];

    const found = await lines((await asked(speechRoute, message("57"))).answer);

    expect(spoken(found)).toEqual(["The first one.", "The second one."]);
    expect(found.at(-1)).toEqual({ type: "ended", answerId: null, handed: false });
  });

  test("says why the agent's own voice failed, an engine not reached among the reasons", async () => {
    const failed = async () => (await lines((await asked(speechRoute, message("51"))).answer)).at(-1);
    const speechAt = (address: string) =>
      keepAttachments([{ service: "speech", address, icon: "", links: [], name: { en: "speech" }, fills: [{ slot: SPEECH_SLOT }] }]);

    try {
      unsaid = "retired-voice";
      expect(await failed()).toMatchObject({ type: "failed", reason: "retired-voice" });

      speechAt("http://127.0.0.1:1");
      expect(await failed()).toMatchObject({ type: "failed", reason: "unreachable" });
    } finally {
      unsaid = null;
      speechAt(voice.address);
    }
  });

  test("that was spoken is said without its mark", async () => {
    sounds["The first one."] = [1, 0];

    expect(spoken(await lines((await asked(speechRoute, message("54"))).answer))).toEqual(["The first one."]);
  });

  test("sent as a voice note is said from its transcript", async () => {
    sounds["The first one."] = [1, 0];

    expect(spoken(await lines((await asked(speechRoute, message("53"))).answer))).toEqual(["The first one."]);
  });

  test("is another agent's never, and none where the reader may not talk live", async () => {
    voice.asked.length = 0;

    expect((await asked(speechRoute, message("52"))).status).toBe(404);
    expect((await asked(speechRoute, message("58"))).status).toBe(404);
    supervisor = { ...supervisor, liveOn: false };
    expect((await asked(speechRoute, message("51"))).status).toBe(409);
    supervisor = { ...supervisor, liveOn: true };
    expect(voice.asked).toEqual([]);
  });
});

describe("a message's words as the receiver says them", () => {
  const said = async (words: typeof worded, messageId = "51") => {
    worded = words;
    voice.asked.length = 0;
    receiver.asked.length = 0;

    const warn = spyOn(console, "warn").mockImplementation(() => {});

    try {
      const { status, answer: response } = await asked(speechRoute, { ...room, body: { messageId } });

      if (status === 200) await lines(response);

      return { status, warned: warn.mock.calls.length, texts: voice.asked.map((one) => one.body?.text), languages: voice.asked.map((one) => one.body?.language) };
    } finally {
      worded = null;
      warn.mockRestore();
    }
  };
  const wordsAsked = () => receiver.asked.filter((one) => one.path.includes("/spoken-words"));

  test("are read in place of the message's, in the language named for them", async () => {
    sounds["A first line."] = [1, 0];
    sounds["A second line."] = [2, 0];

    const found = await said({ text: "A first line. A second line.", language: "en" });

    expect(found).toMatchObject({ texts: ["A first line.", "A second line."], languages: ["en", "en"], warned: 0 });
    expect(wordsAsked().map((one) => [one.method, one.path, one.body])).toEqual([["POST", `/rooms/${ROOM}/messages/51/spoken-words`, { account: OWNER }]]);
  });

  test("name no language to the engine where the receiver names none", async () => {
    await said({ text: "A first line.", language: null });

    expect(voice.asked[0]!.body).not.toHaveProperty("language");
  });

  test("give way to the message's own where the receiver refuses or answers none", async () => {
    sounds["The first one."] = [1, 0];
    sounds["The second one."] = [2, 0];

    for (const words of [null, { text: " ", language: "en" }])
      expect(await said(words)).toMatchObject({ texts: ["The first one.", "The second one."], languages: [undefined, undefined], warned: 1 });
  });

  test("that are not settled, or not answered in time, leave the line unsaid", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    const unheard = async () => {
      voice.asked.length = 0;

      const found = await lines((await asked(speechRoute, { ...room, body: { messageId: "51" } })).answer);

      expect(found).toEqual([{ type: "failed", code: "voice", handed: false, answerId: null, reason: "undecided" }]);
      expect(voice.asked).toEqual([]);
    };

    try {
      undecided = true;
      await unheard();
      undecided = false;

      const late = spyOn(AbortSignal, "timeout").mockImplementation((ms) => (ms === 50_000 ? AbortSignal.abort(new DOMException("late", "TimeoutError")) : timeout(ms)));

      try {
        await unheard();
      } finally {
        late.mockRestore();
      }
    } finally {
      undecided = false;
      warn.mockRestore();
    }
  });

  test("are never asked for a line the route refuses", async () => {
    for (const messageId of ["52", "58"]) {
      expect((await said(null, messageId)).status).toBe(404);
      expect(wordsAsked()).toEqual([]);
    }
  });
});

describe("a talk's waiting sounds", () => {
  const sound = { ...room, params: { chatId: String(ROOM), name: "one" } };

  test("are the agent's own voice's, and none where a chosen service says the lines or the voice hands none out", async () => {
    voice.asked.length = 0;

    expect((await asked(waitingListRoute, room)).answer).toEqual(["one"]);
    expect([...new Uint8Array(await (await asked(waitingRoute, sound)).answer!.arrayBuffer())]).toEqual([7, 0]);
    expect(voice.asked.map((one) => one.headers?.["owner-key"] ?? null)).toEqual([null, null]);

    const held = supervisor;

    try {
      supervisor = { ...held, voice: "voice-b" };
      expect((await asked(waitingListRoute, room)).answer).toEqual([]);
      supervisor = { ...held, liveVoice: 4 };
      expect((await asked(waitingListRoute, room)).answer).toEqual([]);
      expect((await asked(waitingRoute, sound)).status).toBe(404);
    } finally {
      supervisor = held;
    }
  });

  test("are refused to an account that may not write in the room", async () => {
    const session = globals.requireUserSession;

    globals.requireUserSession = async () => ({ user: { name: "tester", id: OWNER + 1 }, sid: "bmo.sid=tester" });
    voice.asked.length = 0;

    try {
      expect((await asked(waitingListRoute, room)).status).toBe(403);
      expect((await asked(waitingRoute, sound)).status).toBe(403);
      expect(voice.asked).toEqual([]);
    } finally {
      globals.requireUserSession = session;
    }
  });
});

describe("the sentences of words still arriving", () => {
  test("are handed over as they close on their own script's mark, and a period after a digit waits", () => {
    for (const sentence of [SCRIPTS.hindi[0]!, SCRIPTS.arabic[0]!]) expect(new Sentences().push(sentence)).toEqual([sentence]);

    expect(new Sentences().push("Item 12.")).toEqual([]);
  });
});
