import { describe, expect, test } from "bun:test";

import { chipStanding, VoiceChipPlayer } from "../../../apps/web/app/domain/voice-chip-player";

import type { ChipDevice } from "../../../apps/web/app/domain/voice-chip-player";
import type { FeedItem } from "../../../apps/web/app/domain/room";
import type { LiveTalkLine } from "../../../apps/web/shared/live-talk";

// One line's voice played from its chip, with the sound and the voice standing in.

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 50; turn++) await Promise.resolve();
};

const recorded = (id: string): FeedItem => ({ key: `m${id}`, messageId: id, voiceNote: { id: 7 } }) as FeedItem;
const written = (id: string): FeedItem => ({ key: `m${id}`, messageId: id }) as FeedItem;

const spoken: LiveTalkLine[] = [
  { type: "sentence", index: 0, text: "An answer." },
  { type: "sound", index: 0, data: btoa("\u0001\u0000") },
  { type: "ended", answerId: null, handed: false }
];

function chip(unsaid: Record<string, null> = {}, lines: LiveTalkLine[] = spoken) {
  const log: string[] = [];
  const failures: (string | undefined)[] = [];
  let endRecording: (() => void) | null = null;
  let endSaid: (() => void) | null = null;
  // The context's clock, and when the next said piece would start: each piece lasts a second.
  const clock = { now: 10, next: 10 };
  let element: ((on: boolean) => void) | null = null;

  const open = (): ChipDevice => {
    log.push("open");

    return {
      recording: (url, signal, playing) => {
        log.push(`recording ${url}`);
        element = playing;
        playing(true);

        return new Promise<void>((done) => {
          endRecording = done;
          signal.addEventListener("abort", () => done());
        });
      },
      player: {
        play: () => {
          const at = Math.max(clock.now, clock.next);

          clock.next = at + 1;
          log.push("said");

          return { at, seconds: 1 };
        },
        drained: () => new Promise<void>((done) => (endSaid = done)),
        close: () => {}
      },
      recorded: () => ({ position: 2, length: 8 }),
      heard: () => clock.now,
      pause: () => void log.push("pause"),
      resume: async () => void log.push("resume"),
      close: () => (endSaid?.(), log.push("close"))
    };
  };
  const player = new VoiceChipPlayer({
    open,
    speech: async (id) =>
      unsaid[id] === null
        ? null
        : (async function* () {
            yield* lines;
          })(),
    recordingUrl: (messageId, attachmentId) => `${messageId}/${attachmentId}`,
    changed: () => {},
    failed: (reason) => failures.push(reason)
  });

  return { player, log, clock, heldByElement: (on: boolean) => element!(on), failures: () => failures, endRecording: () => endRecording!(), endSaid: () => endSaid!() };
}

describe("the chip a row stands", () => {
  const line = (over: Partial<FeedItem>): FeedItem => ({ key: "m1", messageId: "1", ...over }) as FeedItem;

  test("turns while the recording is made and is ready once it stands", () => {
    expect(chipStanding(line({ voiceUnkept: { id: 0, making: true } }), true)).toBe("making");
    expect(chipStanding(line({ voiceNote: { id: 7 } as FeedItem["voiceNote"] }), false)).toBe("ready");
  });

  test("goes where no recording came, unless a talk's voice can say the line again", () => {
    expect(chipStanding(line({ voiceUnkept: { id: 0, making: false } }), true)).toBeNull();
    expect(chipStanding(line({ sayable: true }), true)).toBe("ready");
    expect(chipStanding(line({ sayable: true }), false)).toBeNull();
  });
});

describe("a voice chip's player", () => {
  test("plays a line's recording to its end", async () => {
    const { player, log, endRecording } = chip();

    player.toggle(recorded("1"));
    await settle();
    expect([player.current, player.state]).toEqual(["m1", "playing"]);
    endRecording();
    await settle();

    expect(log).toEqual(["open", "recording 1/7", "close"]);
    expect([player.current, player.state]).toEqual([null, null]);
  });

  test("asks for a sound's recording as one no cache keeps", async () => {
    const { player, log } = chip();

    player.toggle({ ...recorded("1"), sounds: [{ code: "knock" }] });
    await settle();
    player.toggle(recorded("2"));
    await settle();

    expect(log.filter((line) => line.startsWith("recording"))).toEqual(["recording 1/7&uncached=1", "recording 2/7"]);
  });

  test("says again a line without a recording", async () => {
    const { player, log, endSaid } = chip();

    player.toggle(written("2"));
    await settle();
    expect([player.current, player.state]).toEqual(["m2", "playing"]);
    endSaid();
    await settle();

    expect(log).toEqual(["open", "said", "close"]);
    expect(player.current).toBeNull();
  });

  test("holds a line at a second press and carries it on at a third", async () => {
    const { player, log, endRecording } = chip();

    player.toggle(recorded("1"));
    await settle();
    player.toggle(recorded("1"));
    expect([player.current, player.state]).toEqual(["m1", "paused"]);
    expect(player.place()).toEqual({ key: "m1", playing: false, position: 2, length: 8, sentences: null });
    player.toggle(recorded("1"));
    expect([player.current, player.state]).toEqual(["m1", "playing"]);
    endRecording();
    await settle();

    expect(log).toEqual(["open", "recording 1/7", "pause", "resume", "close"]);
    expect(player.place()).toBeNull();
  });

  test("follows a recording held by something other than the chip", async () => {
    const { player, heldByElement } = chip();

    player.toggle(recorded("1"));
    await settle();
    heldByElement(false);
    expect(player.state).toBe("paused");
    heldByElement(true);
    expect(player.state).toBe("playing");
  });

  test("keeps a said-again line held while its sound still arrives", async () => {
    const { player, clock, endSaid } = chip({}, [
      { type: "sentence", index: 0, text: "One." },
      { type: "sound", index: 0, data: btoa("\u0001\u0000") },
      { type: "sound", index: 0, data: btoa("\u0001\u0000") },
      { type: "sentence", index: 1, text: "Two." },
      { type: "sound", index: 1, data: btoa("\u0001\u0000") },
      { type: "ended", answerId: null, handed: false }
    ]);

    player.toggle(written("2"));
    await settle();
    player.toggle(written("2"));

    expect(player.state).toBe("paused");
    player.toggle(written("2"));
    clock.now = 12.5;
    expect(player.place()).toEqual({
      key: "m2",
      playing: true,
      position: 2.5,
      length: 3,
      sentences: [
        { text: "One.", start: 0, seconds: 2, whole: true },
        { text: "Two.", start: 2, seconds: 1, whole: true }
      ]
    });
    player.toggle(written("2"));
    clock.now = 20;
    expect(player.place()?.position).toBe(2.5);
    endSaid();
  });

  test("lets go of a said-again line pressed again before its sound comes", async () => {
    const { player, log, failures } = chip();

    player.toggle(written("2"));
    player.toggle(written("2"));
    await settle();

    expect(player.state).toBeNull();
    expect(log).toEqual(["open", "close"]);
    expect(failures()).toEqual([]);
  });

  test("lets another line take over", async () => {
    const { player, log } = chip();

    player.toggle(recorded("1"));
    player.toggle(recorded("3"));
    await settle();

    expect(log).toEqual(["open", "recording 1/7", "close", "open", "recording 3/7"]);
    expect(player.current).toBe("m3");
  });

  test("tells of a line that cannot be said, and stands at none", async () => {
    const { player, failures } = chip({ "2": null });

    player.toggle(written("2"));
    await settle();

    expect(player.current).toBeNull();
    expect(failures()).toEqual([undefined]);
  });

  test("tells why the voice did not say a line", async () => {
    const { player, failures } = chip({}, [{ type: "failed", code: "voice", handed: false, answerId: null, reason: "retired-voice" }]);

    player.toggle(written("2"));
    await settle();

    expect(failures()).toEqual(["retired-voice"]);
  });
});
