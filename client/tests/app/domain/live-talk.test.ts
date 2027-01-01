import { describe, expect, test } from "bun:test";

import { globalsRestoredAfter } from "../../support/globals";

import { lineFollower, LIVE_CLOSING_MS, LIVE_MADE_MS, LIVE_MISSED_AGAIN_MS, LIVE_PART_MS, LiveTalk, serviceFailureText, voiceFailureText } from "../../../apps/web/app/domain/live-talk";
import { LIVE_WAITING_FIRST_MS, LIVE_WAITING_GAP_MS } from "../../../apps/web/app/domain/live-waiting";
import { linesOf, microphoneAsked, openTalkDevice, talkPlayer, talkRoad } from "../../../apps/web/app/domain/live-talk-device";

import type { TalkSocket } from "../../../apps/web/app/domain/live-link";
import type { Captions, EarHandlers, LiveState, LiveTimes, SoundEvents, TalkFailure, TalkVoices } from "../../../apps/web/app/domain/live-talk";
import type { LiveSocketEvent, LiveTalkLine, LiveVoice, SoundRoad } from "../../../apps/web/shared/live-talk";
import type { BotEvent, VoiceBriefing } from "../../../apps/web/shared/types";

// A live talk in the browser (docs/web.md, 「Live talk」): all the microphone's sound sent as it comes and the agent's lines played as
// they are made, with the microphone, the socket and the speaker standing in.

globalsRestoredAfter(["$fetch", "AudioContext", "navigator"]);

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 50; turn++) await Promise.resolve();
};

const heard = (messageId: string | null, text = "hello"): LiveTalkLine => ({ type: "heard", messageId, text, speaker: null, unknown: null });
const ended = (answerId: string | null, handed = false): LiveTalkLine => ({ type: "ended", answerId, handed });

// 32 ms of sound, as the detector hands it.
const FRAME = 512;

class Socket implements TalkSocket {
  // The words sent, the samples of sound, and how many of those are not blank.
  words: Record<string, unknown>[] = [];
  beats: Record<string, unknown>[] = [];
  // What was sent, in the order it was: `sound`, or a word's type.
  sent: unknown[] = [];
  samples = 0;
  real = 0;
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((message: { data: unknown }) => void) | null = null;
  onclose: ((closed: { code: number }) => void) | null = null;

  send(data: string | ArrayBuffer): void {
    if (typeof data === "string") {
      const word = JSON.parse(data) as Record<string, unknown>;

      this.sent.push(word.type);
      (word.type === "beat" ? this.beats : this.words).push(word);
    } else {
      this.sent.push("sound");
      this.samples += data.byteLength / 2;
      this.real += new Int16Array(data).filter((one) => one !== 0).length;
    }
  }

  close(): void {
    this.closed = true;
  }

  says(event: LiveSocketEvent): void {
    this.onmessage!({ data: JSON.stringify(event) });
  }

  speaking(on: boolean): void {
    this.says({ type: "speaking", on });
  }

  // A part of all that was sent.
  part(messageId: string | null, text = "hello", voice: LiveVoice | null = null, held: string[] = []): void {
    this.says({ type: "part", messageId, text, voice, held, to: this.samples });
  }

  answers(): void {
    this.says({ type: "beat", n: this.beats.at(-1)!.n as number });
  }

  types(): unknown[] {
    return this.words.map((word) => word.type);
  }
}

const speech = (id: number, messageId: string | null): VoiceBriefing => ({
  id,
  chatId: 1,
  messageId,
  kind: "speech",
  title: null,
  state: "waiting",
  durationMs: null,
  plays: true,
  voiceMessageId: null,
  spoken: true,
  soundAt: 1_000_000,
  finishedAt: null,
  talkAccount: null
});

// `opening` runs while the talk opens, before its device stands.
async function talk(opening?: (one: LiveTalk) => void, loudspeaker = false) {
  let ears!: EarHandlers;
  let clock = 1_000_000;
  const states: LiveState[] = [];
  const times: LiveTimes[] = [];
  const captions: Captions[] = [];
  const voices: TalkVoices[] = [];
  const failures: TalkFailure[] = [];
  const reasons: (string | undefined)[] = [];
  const sockets: Socket[] = [];
  const starts: number[] = [];
  // Whether each socket was opened for an ended talk's last words.
  const left: boolean[] = [];
  const timers: { ms: number; run: () => void; off: boolean }[] = [];
  const played: string[] = [];
  const speaker: string[] = [];
  const own: number[] = [];
  const uneven: boolean[] = [];
  const roads: SoundRoad[] = [];
  let udpRoad = (_: SoundRoad): void => {};
  const beating: { run: () => void; off: boolean }[] = [];
  // The waiting sounds made, by their places, and the stops.
  const waitings: (number | "stop")[] = [];
  let sounded = (): void => {};
  let events: SoundEvents | null = null;
  // The room's spoken lines as a read of them answers.
  const lines: BotEvent[] = [];
  const one = new LiveTalk({
    async open(handlers) {
      ears = handlers;
      opening?.(one);

      return {
        ears: { loudspeaker, speaking: () => {}, close: () => {} },
        speaker: {
          play: (url, next) => {
            played.push(url);
            events = next;
          },
          hush: () => speaker.push("hush"),
          resume: () => speaker.push("resume"),
          stop: () => speaker.push("stop"),
          heardSeconds: () => 1.25,
          lineSeconds: () => 2,
          madeSeconds: () => 2,
          close: () => {}
        },
        udp: { start: (_stun, _say, road) => (udpRoad = road), told: () => {}, broke: () => {} },
        waiting: {
          count: () => 4,
          play: (index, ended) => {
            waitings.push(index);
            sounded = ended;
          },
          stop: () => waitings.push("stop")
        }
      };
    },
    random: () => 0,
    socket: (_since, at, leaving) => {
      left.push(leaving);

      const socket = new Socket();

      sockets.push(socket);
      starts.push(at);

      return socket;
    },
    soundUrl: (id) => `/sound/${id}`,
    lines: async () => lines,
    sounding: (id) => own.push(id),
    waits: () => ({ silenceMs: 300, patienceMs: 1_200 }),
    now: () => clock,
    after: (ms, run) => {
      const timer = { ms, run, off: false };

      timers.push(timer);

      return () => void (timer.off = true);
    },
    every: (_, run) => {
      const timer = { run, off: false };

      beating.push(timer);

      return () => void (timer.off = true);
    },
    page: () => ({ hidden: false, offline: false }),
    uneven: (on) => uneven.push(on),
    road: (road) => roads.push(road),
    changed: (state) => states.push(state),
    timed: (next) => times.push(next),
    caption: (next) => captions.push(next),
    voiced: (next) => voices.push(next),
    failed: (what, _, reason) => {
      failures.push(what);
      reasons.push(reason);
    }
  });

  await one.start();
  sockets[0]?.onopen?.();

  // The samples the microphone handed over.
  let mic = 0;
  const frames = (ms: number, voice: boolean): void => {
    for (let at = 0; at < ms; at += 32) {
      clock += 32;
      mic += FRAME;
      ears.frame(new Int16Array(FRAME).fill(1), voice, voice);
    }
  };

  return {
    one,
    states,
    times,
    captions,
    voices,
    mic: () => mic,
    failures,
    reasons,
    sockets,
    starts,
    left,
    timers,
    played,
    speaker,
    own,
    lines,
    uneven,
    roads,
    udpStands: () => udpRoad("udp"),
    stalls: (on: boolean) => ears.stalled(on),
    // A step of the beat's timer, `ms` after the one before.
    beats(ms = 1_000): void {
      clock += ms;
      for (const timer of beating) if (!timer.off) timer.run();
    },
    waitings,
    endsWaiting: () => sounded(),
    pending: () => timers.filter((timer) => !timer.off && [LIVE_WAITING_FIRST_MS, LIVE_WAITING_GAP_MS].includes(timer.ms)).length,
    frames,
    socket: () => sockets.at(-1)!,
    // Speech long enough to be surely speech.
    speaks(ms = 640): void {
      frames(ms, true);
      ears.started();
    },
    sounds: () => events!.sounding(),
    breaks: () => events!.failed(new Error("broke off")),
    dries: () => events!.dry!(),
    ends: () => events!.ended(),
    fire: (ms: number) => timers.filter((timer) => timer.ms === ms && !timer.off).forEach((timer) => (timer.off = true, timer.run())),
    tick: (ms: number) => (clock += ms),
    person: () => captions.at(-1)!.person
  };
}

describe("what is said", () => {
  test("all goes as it comes, silence included", async () => {
    const t = await talk();

    t.frames(1_000, false);
    t.speaks();
    t.frames(1_000, false);

    expect([t.socket().samples, t.socket().real]).toEqual([t.mic(), t.mic()]);
    expect(t.socket().words).toEqual([]);
  });

  test("shows as it is heard, and words that left nothing give the line back", async () => {
    const t = await talk();

    t.speaks();
    t.frames(400, false);
    t.socket().speaking(true);
    t.socket().says({ type: "partial", text: "hel", voice: null });
    expect(t.person()).toBe("hel");
    expect(t.captions.at(-1)!.messageId).toBeUndefined();
    t.socket().part("10", "hello");
    t.socket().speaking(false);
    expect([t.person(), t.captions.at(-1)!.messageId]).toEqual(["hello", "10"]);

    t.socket().speaking(true);
    t.socket().says({ type: "partial", text: "um", voice: null });
    t.socket().speaking(false);
    expect(t.person()).toBe("hello");
  });

  test("names each voice by its number, for its earlier lines too, and starts over where a number is given again", async () => {
    const t = await talk();
    const voice = (speaker: string | null, settled: boolean): LiveVoice => ({ number: 1, speaker, unknown: null, settled });

    t.socket().part("10", "first", voice(null, false));
    t.socket().says({ type: "partial", text: "next", voice: voice("tester", true) });
    t.socket().part("11", "next", voice(null, true));

    expect(t.captions.at(-1)!.voice).toBe(1);
    expect([...t.voices.at(-1)!.lines]).toEqual([["10", 1], ["11", 1]]);
    expect(t.voices.at(-1)!.voices.get(1)).toEqual(voice("tester", true));

    t.socket().part("12", "another", voice(null, false));

    expect([...t.voices.at(-1)!.lines]).toEqual([["12", 1]]);
    expect(t.voices.at(-1)!.voices.get(1)).toEqual(voice(null, false));
  });

  test("keeps a voice's lines where a guess about it ran ahead of the part before", async () => {
    const t = await talk();

    t.socket().part("10", "first", { number: 1, speaker: null, unknown: null, settled: false });
    t.socket().says({ type: "partial", text: "next", voice: { number: 1, speaker: "tester", unknown: null, settled: true } });
    t.socket().part("11", "next", { number: 1, speaker: null, unknown: null, settled: false });

    expect([...t.voices.at(-1)!.lines]).toEqual([["10", 1], ["11", 1]]);
    expect(t.voices.at(-1)!.voices.get(1)!.speaker).toBe("tester");
  });

  test("and a part may still be cut from is sent again first on a socket that broke, and a refused one ends the talk", async () => {
    const t = await talk();

    t.frames(320, false);
    t.socket().says({ type: "quiet", to: t.socket().samples });
    const letGo = t.mic();

    t.frames(640, true);
    t.socket().onclose!({ code: 1006 });
    t.fire(250);
    t.socket().onopen!();

    expect(t.sockets).toHaveLength(2);
    expect(t.socket().samples).toBe(t.mic() - letGo);
    // The new socket is told where in the talk's sound what it is sent begins.
    expect(t.starts).toEqual([0, letGo]);

    t.socket().onclose!({ code: 1008 });
    expect(t.failures).toEqual(["turn"]);
    expect(t.one.state).toBe("off");
  });

  test("is opened again for four minutes after it broke, and given up past them", async () => {
    const t = await talk();
    const waits: number[] = [];
    const broken = (): void => {
      t.socket().onclose!({ code: 1013 });

      const timer = t.timers.findLast((one) => !one.off && [250, 500, 1_000].includes(one.ms));

      if (timer === undefined) return;

      waits.push(timer.ms);
      t.tick(timer.ms);
      t.fire(timer.ms);
    };

    for (let at = 0; at < 30; at++) broken();

    // Back within them, it goes on.
    t.socket().onopen!();
    t.socket().says({ type: "ready", betweenLinesMs: 800 });
    expect([t.failures, t.one.state]).toEqual([[], "listening"]);
    expect(waits.slice(0, 4)).toEqual([250, 500, 1_000, 1_000]);

    for (let at = 0; at < 400 && t.one.state !== "off"; at++) broken();

    expect(waits.reduce((all, one) => all + one, 0)).toBeLessThanOrEqual(240_000);
    expect(waits.reduce((all, one) => all + one, 0)).toBeGreaterThan(239_000);
    expect(t.failures).toEqual(["turn"]);
    expect(t.one.state).toBe("off");
  });

  test("reads uneven at once as the socket breaks, until the next is ready and answers a beat sent behind the sound held", async () => {
    const t = await talk();

    t.frames(320, false);
    t.socket().onclose!({ code: 1006 });
    expect(t.uneven).toEqual([true]);

    // Three minutes without a socket, the sound held meanwhile.
    t.tick(180_000);
    t.frames(320, false);
    t.fire(250);

    const next = t.socket();

    next.onopen!();
    expect(next.sent).toEqual([...Array<string>(20).fill("sound"), "beat"]);
    expect(next.beats[0]).toMatchObject({ broke: 1006 });
    expect(next.beats[0]!.unmadeMs as number).toBeGreaterThanOrEqual(180_000);

    // A console just started answers before it can serve, and closes.
    next.answers();
    expect(t.uneven).toEqual([true]);
    next.says({ type: "ready", betweenLinesMs: 800 });
    t.frames(32, false);
    t.beats();
    next.answers();
    expect(t.uneven).toEqual([true, false]);
    // What a beat answered carried is told no more.
    t.frames(32, false);
    t.beats();
    expect(next.beats.at(-1)!.broke).toBeNull();
    for (const stood of ["sleptMs", "unmadeMs"]) expect(next.beats.at(-1)![stood] as number).toBeLessThan(2_000);
  });

  test("reads uneven where a beat goes unanswered for 2 s, telling in the next what it said", async () => {
    const t = await talk();

    t.socket().says({ type: "ready", betweenLinesMs: 800 });
    // The page's timer stood still for five seconds before the first.
    t.beats(6_000);
    t.beats();
    expect(t.uneven).toEqual([]);
    t.beats();
    expect(t.uneven).toEqual([true]);
    expect(t.socket().beats.at(-1)).toMatchObject({ sleptMs: 5_000 });

    t.socket().answers();
    expect(t.uneven).toEqual([true, false]);
  });

  test("reads uneven while the microphone stalls, and no longer once the talk is off", async () => {
    const t = await talk();

    t.stalls(true);
    t.stalls(false);
    t.stalls(true);
    t.one.stop();

    expect(t.uneven).toEqual([true, false, true, false]);
  });

  test("plays once a line told sounding, then ended, while it opened", async () => {
    const t = await talk((one) => {
      one.speech("sounding", speech(1, "20"));
      one.speech("ended", { ...speech(1, "20"), state: "done" });
    });

    t.sounds();
    t.ends();

    expect(t.played).toEqual(["/sound/1"]);
  });

  test("keeps silent a line held while it opened", async () => {
    const t = await talk((one) => {
      one.speech("sounding", speech(1, "20"));
      one.speechHeld(1, "20", true);
    });

    t.sounds();

    expect([t.speaker, t.own]).toEqual([["stop"], []]);
  });

  test("lets go of the lines told while it opened where it is turned off meanwhile", async () => {
    let off = true;
    const t = await talk((one) => {
      if (!off) return;

      off = false;
      one.speech("sounding", speech(1, "20"));
      one.stop();
    });

    await t.one.start();

    expect(t.played).toEqual([]);
  });

  test("that broke takes up the lines made meanwhile, each played once", async () => {
    const t = await talk();
    const line = (id: number): BotEvent => ({ id: 0, at: 0, type: "voice-briefing", chatId: 1, messageId: null, phase: "sounding", voice: speech(id, null) });

    t.one.speech("sounding", speech(1, null));
    t.sounds();
    t.ends();
    t.socket().onclose!({ code: 1006 });
    t.fire(250);
    t.lines.push(line(1), line(2));
    t.socket().onopen!();
    t.socket().says({ type: "ready", betweenLinesMs: 800 });
    await settle();
    // Lines taken up one after another are left the pause between them, as the socket's `ready` set it.
    expect(t.played).toEqual(["/sound/1"]);
    t.tick(800);
    t.fire(800);
    t.ends();
    // Still being made at the first read.
    t.lines.push(line(3));
    t.fire(LIVE_MISSED_AGAIN_MS);
    await settle();
    t.tick(800);
    t.fire(800);
    t.ends();

    expect(t.played).toEqual(["/sound/1", "/sound/2", "/sound/3"]);
  });

  test("as the talk is turned off still reaches its part before the socket closes", async () => {
    const t = await talk();

    t.speaks();
    t.frames(400, false);
    t.socket().speaking(true);
    t.one.stop();
    expect(t.one.state).toBe("off");
    // The pause that ends it is made up in blank sound, past the patience.
    expect([t.socket().samples - t.mic(), t.socket().real]).toEqual([2_200 * 16, t.mic()]);
    expect(t.socket().closed).toBe(false);
    // The console's server is told the talk is ended, and a socket opened again says so.
    expect(t.socket().words).toContainEqual({ type: "leaving" });
    t.socket().onclose!({ code: 1006 });
    t.timers.findLast((timer) => !timer.off && timer.ms === 250)!.run();
    expect(t.left).toEqual([false, true]);
    t.socket().onopen!();

    t.socket().part("10");
    t.socket().speaking(false);
    expect(t.socket().closed).toBe(true);
    expect(t.timers.some((timer) => timer.ms === LIVE_CLOSING_MS && !timer.off)).toBe(false);
  });

  test("just begun as the talk is turned off is waited for until the engine heard it out", async () => {
    const t = await talk();

    t.speaks();
    t.one.stop();
    t.socket().speaking(false);
    expect(t.socket().closed).toBe(false);
    t.socket().speaking(true);
    t.socket().speaking(false);
    expect(t.socket().closed).toBe(true);
  });

  test("is not waited for by a talk turned off in silence", async () => {
    const t = await talk();

    t.frames(2_000, false);
    t.one.stop();
    expect([t.socket().closed, t.socket().samples]).toEqual([true, t.mic()]);
  });
});

describe("what the agent speaks", () => {
  test("an ended talk is off the UDP road", async () => {
    const t = await talk();

    t.socket().says({ type: "ready", stun: [], betweenLinesMs: 0 });
    t.udpStands();
    t.one.stop();

    expect(t.roads).toEqual(["udp", "websocket"]);
  });

  test("is played in the order it is told, each once, and nothing else of the room is read", async () => {
    const t = await talk();

    t.one.heard([{ messageId: "20", text: "[Voice] the first" }, { messageId: "21", text: "written only" }]);
    t.one.speech("sounding", speech(1, "20"));
    t.one.speech("sounding", speech(2, null));
    t.one.speech("ended", { ...speech(1, "20"), state: "done" });
    t.sounds();

    expect([t.one.state, t.captions.at(-1)!.agent]).toEqual(["speaking", "the first"]);
    expect(t.played).toEqual(["/sound/1"]);

    t.ends();
    t.sounds();
    t.ends();
    expect(t.played).toEqual(["/sound/1", "/sound/2"]);
    expect(t.own).toEqual([1, 2]);
    expect(t.one.state).toBe("listening");
  });

  test("keeps the place it was let go at, whole or cut, while the person's words and the next line come", async () => {
    const t = await talk();
    const line = () => t.captions.at(-1)!.agentLine!;

    t.one.heard([{ messageId: "20", text: "[Voice] again" }, { messageId: "21", text: "[Voice] again" }]);
    t.one.speech("sounding", speech(1, "20"));
    t.one.speech("sounding", speech(2, "21"));
    t.sounds();

    const first = line();

    expect(first.place()).toEqual({ seconds: 1.25, of: 2, made: 2, state: "saying" });
    t.socket().says({ type: "partial", text: "well", voice: null });
    expect(line()).toBe(first);
    t.ends();
    t.sounds();

    // The same words said again are a line of their own.
    expect([first.place().state, line().key === first.key, line().place().state]).toEqual(["whole", false, "saying"]);
    const second = line();

    t.one.stopped([2]);
    t.one.speech("sounding", speech(3, "20"));
    expect(second.place().state).toBe("saying");
    t.one.heard([{ messageId: "21", text: "[Voice] again", deletedAt: 1 }]);
    expect(second.place().state).toBe("cut");

    // A line that fails before it sounds leaves the last one as it was.
    t.breaks();
    expect([line(), second.place().state]).toEqual([second, "cut"]);
  });

  test("is heard by the engine as blank sound of the same length while no voice speaks over it", async () => {
    const t = await talk();

    t.one.speech("sounding", speech(1, "20"));
    t.sounds();
    t.frames(2_016, false);
    t.ends();
    expect([t.socket().samples, t.socket().real]).toEqual([t.mic(), 0]);

    t.frames(320, false);
    expect(t.socket().real).toBe(10 * FRAME);
  });

  test("stops as a voice speaks over it, what was held back going as it was heard, and is told of as cut", async () => {
    const t = await talk();

    t.one.speech("sounding", speech(1, "20"));
    t.sounds();
    t.speaks();

    expect(t.speaker).toEqual(["hush"]);
    expect(t.one.state).toBe("listening");
    expect(t.socket().words.slice(1)).toEqual([{ type: "over" }, { type: "cut", messageId: "20", seconds: 1.3 }]);
    expect(t.socket().samples).toBe(t.mic());
    expect(t.socket().real).toBeGreaterThanOrEqual(300 * 16);
  });

  test("goes on where the engine heard no voice in time", async () => {
    const t = await talk();

    t.one.speech("sounding", speech(1, "20"));
    t.sounds();
    t.speaks();
    t.fire(LIVE_PART_MS);

    expect(t.speaker).toEqual(["hush", "resume"]);
    expect(t.socket().types().at(-1)).toBe("uncut");
  });

  test("waits out what the engine hears, and goes on where that left nothing", async () => {
    const t = await talk();

    t.one.speech("sounding", speech(1, "20"));
    t.sounds();
    t.speaks();
    t.frames(400, false);
    t.socket().speaking(true);
    t.fire(LIVE_PART_MS);
    expect(t.speaker).toEqual(["hush"]);

    t.socket().part(null);
    t.socket().speaking(false);
    expect(t.speaker).toEqual(["hush", "resume"]);
    expect(t.socket().types().at(-1)).toBe("uncut");
  });

  test("goes on where the socket that heard the voice broke and the next hears none", async () => {
    const t = await talk();

    t.one.speech("sounding", speech(1, "20"));
    t.sounds();
    t.speaks();
    t.socket().speaking(true);
    t.socket().onclose!({ code: 1006 });
    t.fire(LIVE_PART_MS);

    expect(t.speaker).toEqual(["hush", "resume"]);
  });

  test("is let go where words were said over it, and what came meanwhile is played in the quiet", async () => {
    const t = await talk();

    t.one.speech("sounding", speech(1, "20"));
    t.sounds();
    t.speaks();
    t.frames(400, false);
    t.socket().speaking(true);
    t.one.speech("sounding", speech(2, "21"));
    t.socket().part("30", "wait");
    expect(t.speaker).toEqual(["hush", "stop"]);
    expect(t.played).toEqual(["/sound/1"]);

    t.socket().speaking(false);
    expect(t.played).toEqual(["/sound/1", "/sound/2"]);
    expect(t.socket().types()).not.toContain("uncut");
  });

  test("waits for words the browser heard begin before the engine told the ones before them over", async () => {
    const t = await talk();

    t.speaks();
    t.socket().speaking(true);
    t.speaks();
    t.socket().speaking(false);
    t.socket().speaking(true);
    t.one.speech("sounding", speech(1, "20"));
    const real = t.socket().real;

    t.frames(320, true);
    expect(t.played).toEqual([]);
    expect(t.socket().real - real).toBe(10 * FRAME);

    t.frames(400, false);
    t.socket().speaking(false);
    expect(t.played).toEqual(["/sound/1"]);
  });

  test("waits for a part the engine hears though the browser heard none begin", async () => {
    const t = await talk();

    t.socket().speaking(true);
    t.one.speech("sounding", speech(1, "20"));
    expect(t.played).toEqual([]);

    t.socket().speaking(false);
    expect(t.played).toEqual(["/sound/1"]);
  });

  test("is told as it first sounds, its name awaited, and its stages stand under the words it answered", async () => {
    const t = await talk();

    t.socket().part("10");
    t.one.speech("sounding", speech(1, null));
    t.tick(300);
    t.sounds();
    expect(t.socket().words).toEqual([]);

    t.tick(50);
    t.one.speech("changed", speech(1, "20"));
    t.sounds();

    expect(t.socket().words).toEqual([{ type: "sounded", messageId: "20", agoMs: 50, playMs: 300 }]);

    t.socket().says({ type: "stages", messageId: "20", stages: { recallMs: 200, totalMs: 900 } });
    expect(t.times).toEqual([{ recallMs: 200, totalMs: 900, messageId: "10" }]);
  });

  test("that fails to play is told broken, once its message is named", async () => {
    const t = await talk();

    t.one.speech("sounding", speech(1, null));
    t.breaks();
    expect(t.socket().words).toEqual([]);

    t.one.speech("changed", speech(1, "20"));
    t.one.speech("changed", speech(1, "20"));

    expect(t.socket().words).toEqual([{ type: "voice-fault", messageId: "20", code: "broken" }]);
  });

  test("whose sound runs out is told dry once, and a line a person cut off tells nothing", async () => {
    const t = await talk();
    const faults = () => t.socket().words.filter((word) => word.type === "voice-fault");

    t.one.speech("sounding", speech(1, "20"));
    t.sounds();
    t.dries();
    t.dries();
    expect(faults()).toEqual([{ type: "voice-fault", messageId: "20", code: "dry" }]);

    t.ends();
    t.one.speech("sounding", speech(2, "21"));
    t.sounds();
    t.speaks();
    t.dries();
    t.socket().part("30", "no wait");
    t.dries();
    t.breaks();

    expect(faults()).toHaveLength(1);
  });

  test("is let go as its message is deleted, and unheard as the engine stops it", async () => {
    const t = await talk();

    t.one.speech("sounding", speech(1, "20"));
    t.sounds();
    t.one.speech("sounding", speech(2, "21"));
    t.one.speech("sounding", speech(3, "22"));
    t.one.stopped([1, 2]);
    expect(t.speaker).toEqual([]);

    t.one.heard([{ messageId: "20", text: "gone", deletedAt: 1 }]);
    expect(t.speaker).toEqual(["stop"]);
    expect(t.played).toEqual(["/sound/1", "/sound/3"]);
  });
});

describe("while a device's voice is heard", () => {
  const background = (t: Awaited<ReturnType<typeof talk>>, on: boolean) => t.socket().says({ type: "background", on });

  // A line of the agent's sounding under a device's voice.
  async function under(loudspeaker = false) {
    const t = await talk(undefined, loudspeaker);

    background(t, true);
    t.one.speech("sounding", speech(1, "20"));
    t.sounds();

    return t;
  }

  test("a voice the browser hears stops nothing, and the engine hearing a person does", async () => {
    const t = await under();

    t.speaks();
    expect(t.speaker).toEqual([]);
    expect(t.one.state).toBe("speaking");

    t.socket().speaking(true);
    expect(t.speaker).toEqual(["hush"]);
    expect(t.socket().words.slice(1).map((word) => word.type)).toEqual(["over", "cut"]);

    // The device's voice still sounds as the person's ends.
    t.frames(64, true);
    t.socket().speaking(false);
    expect(t.speaker).toEqual(["hush", "resume"]);
  });

  test("the engine hears the microphone under a line though the detector tells of no new voice", async () => {
    const t = await under();
    const [sent, real] = [t.socket().samples, t.socket().real];

    t.frames(640, true);
    expect(t.socket().real - real).toBe(t.socket().samples - sent);
  });

  test("a loudspeaker's microphone stays blank under a line, a voice the browser hears or not", async () => {
    const t = await under(true);
    const real = t.socket().real;

    t.speaks();
    t.frames(640, true);

    expect(t.socket().real).toBe(real);
    expect(t.speaker).toEqual([]);
  });

  test("the microphone is blank under a line again once the device is heard no more", async () => {
    const t = await under();

    background(t, false);
    const real = t.socket().real;

    t.frames(640, true);
    expect(t.socket().real).toBe(real);
  });

  test("the engine hears the microphone under a waiting sound, a device told before it or while it sounds", async () => {
    for (const before of [true, false]) {
      const t = await talk();

      if (before) background(t, true);

      t.one.thinks(true);
      t.fire(LIVE_WAITING_FIRST_MS);
      expect(t.waitings).toHaveLength(1);

      if (!before) background(t, true);

      const [sent, real] = [t.socket().samples, t.socket().real];

      t.frames(640, false);
      expect(t.socket().real - real).toBe(t.socket().samples - sent);
    }
  });

  test("what was stopped with no person heard goes on as soon as the device is told", async () => {
    const t = await talk();

    t.one.speech("sounding", speech(1, "20"));
    t.sounds();
    t.speaks();
    background(t, true);

    expect(t.speaker).toEqual(["hush", "resume"]);
    expect(t.socket().types().at(-1)).toBe("uncut");
  });

  test("is forgotten by a socket that broke, so the browser's voice stops the line again", async () => {
    const t = await under();

    t.socket().onclose!({ code: 1006 });
    t.speaks();

    expect(t.speaker).toEqual(["hush"]);
  });
});

describe("thinking of an answer", () => {
  test("lets the microphone go as it is, gives way to a voice, and ends where no answer comes", async () => {
    const t = await talk();

    t.one.thinks(true);
    expect(t.one.state).toBe("thinking");
    t.frames(320, false);
    expect(t.socket().real).toBe(t.mic());

    t.speaks();
    expect(t.one.state).toBe("listening");
    t.frames(400, false);
    t.socket().speaking(true);
    t.socket().part(null);
    t.socket().speaking(false);
    expect(t.one.state).toBe("thinking");

    t.one.thinks(false);
    expect(t.one.state).toBe("listening");
    t.one.thinks(true);
    t.one.lost();
    expect(t.one.state).toBe("listening");
  });

  test("lasts past the round until the line made of it sounds", async () => {
    const t = await talk();

    t.one.thinks(true);
    t.one.speech("created", speech(1, null));
    t.one.thinks(false);
    expect(t.one.state).toBe("thinking");
    t.one.speech("sounding", speech(1, "20"));
    expect(t.one.state).toBe("thinking");
    t.sounds();
    expect(t.one.state).toBe("speaking");
    t.ends();
    expect(t.one.state).toBe("listening");
  });

  test("is not left by a line that is never made, stopped, unsaid, taken back or lost", async () => {
    const t = await talk();
    const gone = [
      () => t.one.speech("ended", { ...speech(1, "20"), state: "failed" }),
      () => t.one.stopped([2]),
      () => t.one.unsaid("20", "speaking-failed"),
      () => t.one.heard([{ messageId: "20", text: "gone", deletedAt: 1 }]),
      () => t.one.lost(),
      () => t.fire(LIVE_MADE_MS)
    ];

    for (const [at, go] of gone.entries()) {
      t.one.speech("created", speech(at + 1, at < 4 ? "20" : "21"));
      expect(t.one.state).toBe("thinking");
      go();
      expect(t.one.state).toBe("listening");
    }
  });
});

describe("a waiting sound", () => {
  async function waited() {
    const t = await talk();

    t.one.thinks(true);
    t.fire(LIVE_WAITING_FIRST_MS);

    return t;
  }

  test("is not heard by the microphone, whose sound goes again once it ends", async () => {
    const t = await waited();
    const { real } = t.socket();

    t.frames(640, false);
    expect([t.waitings, t.socket().real]).toEqual([[0], real]);
    expect(t.socket().samples).toBeGreaterThan(real);

    t.endsWaiting();
    t.frames(320, false);
    expect(t.socket().real).toBeGreaterThan(real);
    expect(t.socket().words).toEqual([]);
  });

  test("stops for a voice, for a line and for a lost stream", async () => {
    const gone: ((t: Awaited<ReturnType<typeof talk>>) => void)[] = [(t) => t.speaks(), (t) => t.one.speech("sounding", speech(1, "20")), (t) => t.one.lost(), (t) => t.one.thinks(false)];

    for (const go of gone) {
      const t = await waited();

      go(t);
      expect(t.waitings).toEqual([0, "stop"]);
      expect(t.pending()).toBe(0);
      expect(t.socket().words).toEqual([]);
    }
  });

  test("holds up no line's start", async () => {
    const t = await waited();

    t.one.speech("sounding", speech(1, "20"));
    expect(t.played).toEqual(["/sound/1"]);
  });

  test("is none where the answer comes first or is on its way", async () => {
    const answered = await talk();

    answered.one.thinks(true);
    answered.one.thinks(false);
    answered.fire(LIVE_WAITING_FIRST_MS);

    const coming = await talk();

    coming.one.thinks(true);
    coming.one.speech("created", speech(1, null));
    coming.fire(LIVE_WAITING_FIRST_MS);

    expect([answered.waitings, coming.waitings]).toEqual([[], []]);
  });

  test("comes three times at most in one spell, none of the last half picked again", async () => {
    const t = await waited();

    for (let at = 0; at < 5; at++) t.fire(LIVE_WAITING_GAP_MS);

    expect(t.waitings).toEqual([0, 1, 2]);
    expect(t.pending()).toBe(0);

    t.one.thinks(false);
    t.one.thinks(true);
    t.fire(LIVE_WAITING_FIRST_MS);
    expect(t.waitings.at(-1)).toBe(0);
  });
});

describe("a held line", () => {
  // Words are said while line 1, of message 20, waits for the quiet, and the part they make holds it.
  async function held() {
    const t = await talk();

    t.speaks();
    t.socket().speaking(true);
    t.one.speech("sounding", speech(1, "20"));
    t.socket().part("30", "no wait", null, ["20"]);
    t.frames(400, false);
    t.socket().speaking(false);

    return t;
  }

  test("does not sound in the quiet, is passed over in turn, and sounds as soon as it is let go", async () => {
    const t = await held();

    expect(t.played).toEqual([]);

    t.one.speech("sounding", speech(2, "21"));
    t.sounds();
    t.ends();
    expect(t.played).toEqual(["/sound/2"]);

    t.one.speechHeld(1, "20", false);
    expect(t.played).toEqual(["/sound/2", "/sound/1"]);
  });

  test("is let go by a later part that lists it no more", async () => {
    const t = await held();

    t.socket().part("31", "go on");

    expect(t.played).toEqual(["/sound/1"]);
  });

  test("still loading is stopped, and sounds once when let go", async () => {
    const t = await talk();

    t.one.speech("sounding", speech(1, "20"));
    t.one.speechHeld(1, "20", true);
    expect(t.speaker).toEqual(["stop"]);

    t.one.speechHeld(1, "20", false);
    t.sounds();
    t.ends();

    expect(t.played).toEqual(["/sound/1", "/sound/1"]);
    expect(t.own).toEqual([1]);
  });

  test("goes on where it was already sounding", async () => {
    const t = await talk();

    t.one.speech("sounding", speech(1, "20"));
    t.sounds();
    t.one.speechHeld(1, "20", true);

    expect([t.one.state, t.speaker]).toEqual(["speaking", []]);
  });

  test("is held though told of before its name", async () => {
    const t = await talk();

    t.socket().speaking(true);
    t.one.speech("sounding", speech(1, null));
    t.socket().part("30", "no wait", null, ["20"]);
    t.one.speech("changed", speech(1, "20"));
    t.socket().speaking(false);

    expect(t.played).toEqual([]);
  });

  test("not in the room yet is held by its briefing, which no part and no name lets go", async () => {
    const t = await talk();

    t.socket().speaking(true);
    t.one.speechHeld(1, null, true);
    t.one.speech("sounding", speech(1, null));
    t.socket().speaking(false);
    t.socket().part("30", "go on");
    t.one.speech("changed", speech(1, "20"));
    expect(t.played).toEqual([]);

    t.one.speechHeld(1, null, false);
    expect(t.played).toEqual(["/sound/1"]);
  });

  test("given up never sounds, whether it stood in the room or not", async () => {
    const t = await held();

    t.one.speechHeld(2, null, true);
    t.one.speech("sounding", speech(2, null));
    t.one.speech("changed", speech(2, "22"));
    t.one.heard([{ messageId: "20", text: "gone", deletedAt: 1 }, { messageId: "22", text: "gone", deletedAt: 1 }]);
    t.socket().part("31", "go on");
    t.one.speechHeld(2, null, false);

    expect(t.played).toEqual([]);
  });
});

describe("two lines of the agent's in a row", () => {
  // A talk told its pause, with one line sounding and the next already waiting.
  async function queued() {
    const t = await talk();

    t.socket().says({ type: "ready", betweenLinesMs: 800 });
    t.one.speech("sounding", speech(1, "20"));
    t.one.speech("sounding", speech(2, "21"));
    t.sounds();

    return t;
  }

  test("stand apart by the pause, each piece sent by itself", async () => {
    const t = await queued();

    t.one.speech("sounding", speech(3, "22"));
    t.ends();
    t.one.speechHeld(9, null, false);
    expect(t.played).toEqual(["/sound/1"]);

    t.tick(800);
    t.fire(800);
    expect(t.played).toEqual(["/sound/1", "/sound/2"]);

    t.sounds();
    t.ends();
    expect(t.played).toEqual(["/sound/1", "/sound/2"]);

    t.tick(800);
    t.fire(800);
    expect(t.played).toEqual(["/sound/1", "/sound/2", "/sound/3"]);
  });

  test("wait only what is left of the pause where the next is told of within it", async () => {
    const t = await talk();

    t.socket().says({ type: "ready", betweenLinesMs: 800 });
    t.one.speech("sounding", speech(1, "20"));
    t.sounds();
    t.ends();
    t.tick(300);
    t.one.speech("sounding", speech(2, "21"));
    expect(t.played).toEqual(["/sound/1"]);

    t.tick(500);
    t.fire(500);
    expect(t.played).toEqual(["/sound/1", "/sound/2"]);
  });

  test("leave the waiting line to words begun in the pause, and sound it at once when let go", async () => {
    const t = await queued();

    t.ends();
    t.tick(200);
    t.speaks();
    t.socket().speaking(true);
    t.fire(800);
    t.socket().part("30", "which bench", null, ["21"]);
    t.frames(400, false);
    t.socket().speaking(false);
    expect(t.played).toEqual(["/sound/1"]);

    t.one.speechHeld(2, "21", false);
    expect(t.played).toEqual(["/sound/1", "/sound/2"]);
  });

  test("do not delay the answer to words kept after the last one", async () => {
    const t = await talk();

    t.socket().says({ type: "ready", betweenLinesMs: 800 });
    t.one.speech("sounding", speech(1, "20"));
    t.sounds();
    t.ends();
    t.socket().part("30", "and then");
    t.one.speech("sounding", speech(2, "31"));

    expect(t.played).toEqual(["/sound/1", "/sound/2"]);
  });

  test("leave no pause after a line that never sounded", async () => {
    const t = await talk();

    t.socket().says({ type: "ready", betweenLinesMs: 800 });
    t.one.speech("sounding", speech(1, "20"));
    t.one.speech("sounding", speech(2, "21"));
    t.breaks();

    expect(t.played).toEqual(["/sound/1", "/sound/2"]);
  });
});

describe("words that were not said aloud", () => {
  test("are told once with their reason, and a line of that message not heard yet is never played", async () => {
    const t = await talk();

    t.one.speech("sounding", speech(1, "20"));
    t.one.speech("sounding", speech(2, "20"));
    t.one.speech("sounding", speech(3, "21"));
    t.one.unsaid("20", "speaking-failed");

    expect(t.reasons).toEqual(["speaking-failed"]);
    expect(t.speaker).toEqual(["stop"]);
    expect(t.played).toEqual(["/sound/1", "/sound/3"]);
  });

  test("leave a line already sounding, whose breaking off is not told of again", async () => {
    const t = await talk();

    t.one.speech("sounding", speech(1, "20"));
    t.sounds();
    t.one.unsaid("20", "speech-slow");

    expect([t.one.state, t.speaker]).toEqual(["speaking", []]);
    t.breaks();
    expect(t.reasons).toEqual(["speech-slow"]);
  });

  test("with no message only tell, and a talk that is off says nothing", async () => {
    const t = await talk();

    t.one.speech("sounding", speech(1, "20"));
    t.one.unsaid(null, "bad-request");
    expect([t.reasons, t.speaker]).toEqual([["bad-request"], []]);

    t.one.stop();
    t.one.unsaid(null, "bad-request");
    expect(t.reasons).toEqual(["bad-request"]);
  });

  test("are said by the engine's reason, a chosen service's first, else only as not heard", () => {
    const said = (key: string): string => key;
    const of = (reason?: string) => voiceFailureText(said, reason).replace("room.error.", "");

    expect(["bad-request", "unconverted-run", "unknown-emotion", "spoken-needed"].map(of)).toEqual(Array(4).fill("live_voice.unreadable"));
    expect(["not-found", "retired-voice", "unspoken-language"].map(of)).toEqual(Array(3).fill("live_voice.unusable"));
    expect(of("unreachable")).toBe("live_voice.unreachable");
    expect(["failed", "speaking-failed", "speech-slow", "undecided"].map(of)).toEqual(Array(4).fill("live_voice.unmade"));
    expect(of("service-gone")).toBe("live_service.gone");
    expect([of("toString"), of(undefined)]).toEqual(["live_voice_failed", "live_voice_failed"]);
  });
});

test("a talk that cannot open the microphone says so and stays off", async () => {
  const failures: TalkFailure[] = [];
  const one = new LiveTalk({
    open: () => Promise.reject(new Error("denied")),
    socket: () => new Socket(),
    lines: async () => [],
    soundUrl: () => "",
    waits: () => undefined,
    random: () => 0,
    now: () => 0,
    after: () => () => {},
    every: () => () => {},
    page: () => ({ hidden: false, offline: false }),
    uneven: () => {},
    road: () => {},
    changed: () => {},
    timed: () => {},
    caption: () => {},
    failed: (what) => failures.push(what)
  });

  await one.start();

  expect(failures).toEqual(["open"]);
  expect(one.state).toBe("off");
});

describe("a chosen speech service's failure", () => {
  test("names the side that failed, and leaves any other code to the talk's own sentence", () => {
    const said = (key: string, params?: Record<string, unknown>): string => (params === undefined ? key : `${key}:${String(params.side)}`);

    expect(serviceFailureText(said, "turn", "service-key-refused")).toBe("room.error.live_service.key_refused:room.error.live_service.hearing");
    expect(serviceFailureText(said, "voice", "service-gone")).toBe("room.error.live_service.gone:room.error.live_service.voice");
    expect(serviceFailureText(said, "voice", "bad-request")).toBeNull();
    expect(serviceFailureText(said, "turn", undefined)).toBeNull();
  });
});

// Android fixes which volume keys a sound follows as its context is made, so the order is what is checked.
test("the agent's sound context is made after the microphone on Android, and before it elsewhere", async () => {
  const opened = async (platform: string): Promise<string[]> => {
    const order: string[] = [];
    let made = 0;

    // Each open ends before the voice detector is loaded: at the second context on Android, at the microphone elsewhere.
    Object.assign(globalThis, {
      AudioContext: class {
        state = "running";

        constructor() {
          order.push("context");
          if (platform === "Android" && ++made === 2) throw new Error("no more");
        }

        resume = async (): Promise<void> => {};
        close = async (): Promise<void> => {};
      },
      navigator: {
        userAgentData: { platform },
        mediaDevices: {
          getUserMedia: async () => {
            order.push("microphone");
            if (platform !== "Android") throw new Error("no microphone");

            return { getTracks: () => [], getAudioTracks: () => [] };
          }
        }
      }
    });
    await expect(openTalkDevice({} as EarHandlers, "/", () => {})).rejects.toThrow("no ");

    return order;
  };
  const timer = globalThis.setTimeout;

  // The pause between one device and the next passes at once.
  globalThis.setTimeout = ((run: () => void) => timer(run, 0)) as typeof setTimeout;

  try {
    expect(await opened("Android")).toEqual(["context", "microphone", "context"]);
    expect(await opened("Windows")).toEqual(["context", "context", "microphone"]);
  } finally {
    globalThis.setTimeout = timer;
  }
});

test("lines of a talk are read whole however they are split", async () => {
  const text = `${JSON.stringify(heard("10"))}\n${JSON.stringify(ended("11"))}\n`;
  const bytes = new TextEncoder().encode(text);
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let at = 0; at < bytes.length; at += 7) controller.enqueue(bytes.slice(at, at + 7));

      controller.close();
    }
  });
  const read: LiveTalkLine[] = [];

  for await (const line of linesOf(body)) read.push(line);

  expect(read).toEqual([heard("10"), ended("11")]);
});

test("the player plays pieces one after another and is drained once the last has ended", async () => {
  const starts: number[] = [];
  const ends: (() => void)[] = [];
  const player = talkPlayer({
    now: () => 0,
    piece: (samples) => ({ duration: samples.length / 24_000, start: (at, ended) => (starts.push(at), ends.push(ended)), stop: () => {} })
  });
  let drained = false;

  player.play(new Uint8Array(48_000));
  player.play(new Uint8Array(48_000));
  const waited = player.drained().then(() => (drained = true));

  ends[0]!();
  await settle();
  expect(drained).toBe(false);
  ends[1]!();
  await waited;
  expect(starts).toEqual([0, 1]);
});

test("the microphone is asked for echo cancellation, without noise suppression or gain control", () => {
  expect(microphoneAsked(null).audio).toMatchObject({ echoCancellation: true, noiseSuppression: false, autoGainControl: false });
  expect(microphoneAsked(null).audio).not.toHaveProperty("deviceId");
});

test("a chosen microphone is asked for without requiring it", () => {
  expect(microphoneAsked("mic-a").audio).toMatchObject({ echoCancellation: true, deviceId: { ideal: "mic-a" } });
});

test("the server's clock is read off the answer that came back soonest, and as this one's where none answers", async () => {
  const globals: Record<string, unknown> = globalThis;
  const real = Date.now;
  let now = 1_000;
  // Each answer's round trip, and how far ahead the server's clock reads in it.
  const asks = [{ trip: 400, ahead: 900 }, { trip: 20, ahead: 500 }, { trip: 100, ahead: 700 }];

  Date.now = () => now;

  try {
    globals.$fetch = async () => {
      const { trip, ahead } = asks.shift()!;

      now += trip;

      return { at: now - trip / 2 + ahead };
    };
    expect(await talkRoad(7).clockAhead()).toBe(500);

    globals.$fetch = async () => Promise.reject(new Error("offline"));
    expect(await talkRoad(7).clockAhead()).toBe(0);
  } finally {
    Date.now = real;
  }
});

test("a microphone's report goes to its room, and failing to send it raises nothing", async () => {
  const sent: [string, unknown][] = [];
  const globals: Record<string, unknown> = globalThis;

  globals.$fetch = async (path: string, options: { body: unknown }) => {
    sent.push([path, options.body]);

    throw new Error("offline");
  };

  const said = { stage: "closed", speaker: true, seconds: 3, error: null, frames: 9, peak: 0.1, speech: 0.9, voices: 1, silence: null, dry: 0, context: "running", sounding: "running", outputMs: 40, heardMs: 40, wireless: false } as const;

  talkRoad(7).report(said);
  await new Promise((done) => setImmediate(done));

  expect(sent).toEqual([["/api/rooms/7/live-microphone", said]]);
});

describe("following another device's line", () => {
  // The server's clock, and what the follower asks of its speaker.
  function followed() {
    const did: string[] = [];
    const clock = { now: 10_000 };
    let ended = (): void => {};
    let place = (): number => 0;
    const follow = lineFollower(
      {
        play: (url, events, at) => {
          did.push(`play ${url}`);
          ended = events.ended;
          place = at!;
        },
        hush: () => void did.push("hush"),
        resume: () => void did.push("resume"),
        stop: () => void did.push("stop")
      },
      (id) => `/sound/${id}`,
      () => clock.now
    );

    return { follow, did, clock, place: () => place(), ended: () => ended() };
  }

  test("plays a line once, holds and carries it on, and lets go of the followed line alone", () => {
    const { follow, did, ended } = followed();

    follow.heard(7, "playing");
    follow.heard(7, "paused");
    follow.heard(7, "playing");
    follow.heard(8, "paused");
    follow.heard(8, "ended");
    follow.heard(7, "ended");
    follow.heard(8, "playing");
    ended();
    follow.heard(8, "playing");

    expect(did).toEqual(["play /sound/7", "hush", "resume", "stop", "play /sound/8", "stop", "play /sound/8"]);
  });

  test("stands where the sounding device told, or where no place came, from the start and then where it was held", () => {
    const told = followed();

    told.follow.heard(7, "playing", { second: 2, at: 9_500 });
    expect(told.place()).toBe(2.5);
    told.follow.heard(7, "playing", { second: 4, at: 10_000 });
    expect(told.place()).toBe(4);

    const untold = followed();

    untold.follow.heard(7, "playing");
    untold.clock.now += 1_000;
    expect(untold.place()).toBe(1);
    untold.follow.heard(7, "paused");
    untold.clock.now += 5_000;
    untold.follow.heard(7, "playing");
    expect(untold.place()).toBe(1);
  });

  test("lets a line go as this device sounds it or it is stopped, and never follows it again", () => {
    const { follow, did } = followed();

    follow.heard(7, "playing");
    follow.own(7);
    follow.heard(7, "playing");
    follow.own(8);
    follow.heard(8, "playing");
    follow.heard(9, "playing");
    follow.stop([9, 10]);
    follow.heard(9, "playing");
    follow.heard(10, "playing");

    expect(did).toEqual(["play /sound/7", "stop", "play /sound/9", "stop"]);
  });
});

describe("a talk that cannot answer", () => {
  test("makes no waiting sound, and stops the one being made", async () => {
    const t = await talk();

    t.one.thinks(true);
    t.fire(LIVE_WAITING_FIRST_MS);
    t.one.cannotAnswer(true);
    expect(t.waitings).toEqual([0, "stop"]);
    expect(t.pending()).toBe(0);

    t.one.cannotAnswer(false);
    expect(t.pending()).toBe(1);
  });
});
