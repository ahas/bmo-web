import { describe, expect, test } from "bun:test";

import { BriefingHost } from "../../../apps/web/app/domain/briefing-host";

import type { AppShown } from "../../../apps/web/app/domain/briefing-host";
import type { VoiceBriefing } from "../../../apps/web/shared/types";

// What a page tells a phone app of the voice briefings and what it takes back (docs/phone-app.md).

const NOW = 1_790_000_000_000;
const ME = 7;

const voice = (over: Partial<VoiceBriefing> = {}): VoiceBriefing => ({
  id: 1, chatId: -32, messageId: "5", kind: "speech", title: "a title", state: "done", durationMs: 900, plays: true,
  voiceMessageId: null, spoken: true, soundAt: NOW, finishedAt: NOW, talkAccount: null, ...over
});

function page(options: { hello?: boolean } = {}) {
  const posted: Record<string, unknown>[] = [];
  const opened: string[] = [];
  const state = { shown: null as AppShown | { key: string } | null, talking: false, now: NOW };
  const bridge = new BriefingHost({
    post: (text) => posted.push(JSON.parse(text) as Record<string, unknown>),
    talking: () => state.talking,
    muted: () => false,
    shown: { key: () => state.shown?.key ?? null, write: (next) => (state.shown = next) },
    open: (to) => opened.push(to),
    base: "/console/",
    origin: "https://console.example.com",
    now: () => state.now
  });

  if (options.hello !== false) bridge.hello({ user: ME, muted: false, autoplay: true, devicesOffAt: null });

  return {
    bridge,
    posted,
    opened,
    state,
    since: () => posted.slice(1),
    app: (said: unknown) => bridge.receive(JSON.stringify(said))
  };
}

const playing = { type: "state", id: 1, phase: "playing", at: 2, length: 10, title: "a title", chatId: -32, messageId: "5" };

describe("what the app is told", () => {
  test("a briefing at its first sound and again once done, and no more", () => {
    const { bridge, since } = page();

    // The engine's word for a line still sounding reads as waiting.
    bridge.briefing("sounding", voice({ state: "waiting", finishedAt: null }), ME);
    bridge.briefing("sounding", voice({ state: "waiting", finishedAt: null }), ME);
    bridge.briefing("ended", voice(), ME);
    bridge.briefing("ended", voice(), ME);

    expect(since().map((said) => [said.type, said.done])).toEqual([["hear", false], ["hear", true]]);
  });

  test("heard alone for the reader's own talk line and for one that comes during a talk", () => {
    const { bridge, state, since } = page();

    bridge.briefing("ended", voice({ talkAccount: ME }), ME);
    state.talking = true;
    bridge.briefing("sounding", voice({ id: 2, state: "waiting" }), ME);
    state.talking = false;
    bridge.briefing("ended", voice({ id: 2 }), ME);

    expect(since()).toEqual([{ type: "heard", id: 1 }, { type: "heard", id: 2 }]);
  });

  test("nothing of a full reading, one not played by itself, one that did not end done or one grown old", () => {
    const { bridge, since } = page();

    for (const over of [{ kind: "full" }, { plays: false }, { state: "failed" }, { state: "stopped" }, { spoken: false }, { soundAt: NOW - 31 * 60_000 }] as const) {
      bridge.briefing("ended", voice(over), ME);
    }

    expect(since()).toEqual([]);
  });

  test("hello first, then what held and what came before it but what grew old meanwhile", () => {
    const { bridge, posted, state } = page({ hello: false });

    bridge.hush(true);
    bridge.briefing("ended", voice(), ME);
    bridge.briefing("ended", voice({ id: 2, soundAt: NOW + 20 * 60_000 }), ME);
    expect(posted).toEqual([]);

    state.now = NOW + 40 * 60_000;
    bridge.hello({ user: ME, muted: false, autoplay: true, devicesOffAt: null });

    expect(posted.map((said) => [said.type, said.id ?? said.on ?? said.v])).toEqual([["hello", 1], ["hush", true], ["hear", 2]]);
  });
});

describe("what the app says", () => {
  test("a state stands the player, its presses reaching the app", () => {
    const { app, state, since } = page();

    app(playing);

    const shown = state.shown as AppShown;

    expect(shown).toMatchObject({ key: "briefing:1", phase: "playing", to: "/rooms/-32?at=5" });
    state.now = NOW + 3_000;
    expect(shown.position()).toEqual({ at: 5, length: 10 });

    shown.play();
    shown.pause();
    shown.stop();

    expect(since()).toEqual([{ type: "play", id: 1 }, { type: "pause", id: 1 }, { type: "stop" }]);
    expect(state.shown).toBeNull();
  });

  test("an end clears the briefing it names and no other", () => {
    const { app, state } = page();

    app(playing);
    app({ ...playing, id: 9, phase: "ended" });
    expect(state.shown?.key).toBe("briefing:1");

    app({ ...playing, phase: "ended" });
    expect(state.shown).toBeNull();
  });

  test("the trial voice is not written over, and the app's briefing stands once it has gone", () => {
    const { bridge, app, state } = page();

    state.shown = { key: "trial" };
    app(playing);
    expect(state.shown.key).toBe("trial");

    state.shown = null;
    bridge.restore();
    expect((state.shown as { key: string } | null)?.key).toBe("briefing:1");
  });

  test("open goes to a path of this console and nowhere else", () => {
    const { app, opened } = page();

    for (const to of ["https://elsewhere.example.com/console/rooms/1", "//elsewhere.example.com/console/rooms/1", "javascript:alert(1)", "/other/rooms/1", "/console/../other", 5]) {
      app({ type: "open", to });
    }

    app({ type: "open", to: "/console/rooms/-32?at=5" });

    expect(opened).toEqual(["/rooms/-32?at=5"]);
  });

  test("what does not read is dropped", () => {
    const { bridge, app, state, since, opened } = page();

    bridge.receive("not json");
    bridge.receive(undefined);
    bridge.receive(playing);
    app(null);
    app({ type: "unknown" });
    app({ ...playing, phase: "sideways" });
    app({ ...playing, id: "1" });
    app({ ...playing, at: -1 });
    app({ ...playing, messageId: "x" });

    expect(state.shown).toBeNull();
    expect(since()).toEqual([]);
    expect(opened).toEqual([]);
  });
});
