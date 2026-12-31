import { expect, test } from "bun:test";

import { STALL_MS, udpSpeaker } from "../../../apps/web/app/domain/live-talk-udp";

import type { PieceSpeaker } from "../../../apps/web/app/domain/live-talk-pieces";
import type { UdpSound } from "../../../apps/web/app/domain/udp-sound";
import type { LiveSocketWord } from "../../../apps/web/shared/live-talk";

const TICKS = 48_000;
// The RTP time a line begins at, near the clock's wrap.
const BEGAN = 2 ** 32 - TICKS;

function talk() {
  const words: LiveSocketWord[] = [];
  const told: string[] = [];
  const pieces: (string | number)[][] = [];
  let up = true;
  let at: number | undefined;
  let now = 0;
  let look = (): void => {};
  const roads: string[] = [];
  let stood = (_up: boolean): void => {};
  const player: PieceSpeaker = {
    play: (url) => void pieces.push(["play", url]),
    playFrom: (url, _events, seconds) => void pieces.push(["from", url, seconds]),
    hush: () => {},
    resume: () => {},
    stop: () => {},
    heardSeconds: () => 0,
    lineSeconds: () => null,
    madeSeconds: () => 0,
    close: () => {},
    dry: 0
  };
  const sound: UdpSound = {
    start: () => {},
    told: () => {},
    get up() {
      return up;
    },
    playing: () => at,
    levels: () => {}, mute: () => {},
    close: () => {}
  };
  const speaker = udpSpeaker(player, {
    connect: (_say, told) => {
      stood = told;

      return sound;
    },
    quiet: () => {},
    every: (_ms, run) => {
      look = run;

      return () => void (look = () => {});
    },
    now: () => now
  });

  speaker.start([], (word) => words.push(word), (road) => roads.push(road));
  stood(true);

  const asked = () => words.findLast((word) => word.type === "line")!;

  return {
    speaker,
    told,
    pieces,
    words,
    roads,
    asked,
    play: () => speaker.play("/line", { sounding: () => told.push("sounding"), ended: () => told.push("ended"), failed: () => told.push("failed") }, undefined, 7),
    begins: (ticks = BEGAN) => speaker.told({ type: "line", n: asked().n, began: ticks }),
    // The RTP time `seconds` into the line is played.
    hears(seconds: number, from = BEGAN) {
      at = (from + seconds * TICKS) >>> 0;
      look();
    },
    passes(ms: number) {
      now += ms;
      look();
    },
    drops() {
      up = false;
      look();
    }
  };
}

test("a line spoken over is stopped at once, at what was heard of it, and goes on from there", () => {
  const line = talk();

  line.play();
  line.begins();
  line.hears(1.49);
  line.speaker.hush();
  expect(line.words.at(-1)).toEqual({ type: "line-stop" });
  expect(line.speaker.heardSeconds()).toBeCloseTo(1.5);
  // What still comes of the request given up moves nothing.
  line.hears(1.8);
  expect(line.speaker.heardSeconds()).toBeCloseTo(1.5);
  line.speaker.resume();
  expect(line.asked()).toMatchObject({ briefingId: 7, from: 1.5 });
  line.begins(BEGAN + 3 * TICKS);
  line.hears(0.49, BEGAN + 3 * TICKS);
  expect(line.speaker.heardSeconds()).toBeCloseTo(2);
  // Told again as it goes on, as the piece player tells it.
  expect(line.told).toEqual(["sounding", "sounding"]);
});

test("a line ends as the start of its last frame is played", () => {
  const line = talk();

  line.play();
  line.begins();
  line.speaker.told({ type: "line", n: line.asked().n, ended: (BEGAN + 2 * TICKS) >>> 0 });
  expect(line.speaker.lineSeconds()).toBe(2);
  line.hears(1.98);
  expect(line.told).toEqual(["sounding"]);
  line.hears(1.99);
  expect(line.told).toEqual(["sounding", "ended"]);
  // Its length holds for the subtitles read as it is let go.
  expect(line.speaker.lineSeconds()).toBe(2);
});

test("a line whose connection drops, or whose sound stops coming, goes on in pieces from the same place", () => {
  for (const breaks of [(line: ReturnType<typeof talk>) => line.drops(), (line: ReturnType<typeof talk>) => line.passes(STALL_MS), (line: ReturnType<typeof talk>) => line.speaker.broke()]) {
    const line = talk();

    line.play();
    line.begins();
    line.hears(0.99);
    breaks(line);
    expect(line.pieces).toEqual([["from", "/line", 1]]);
    expect(line.roads).toEqual(["udp", "websocket"]);
  }
});

test("an earlier request's loss is not the line's", () => {
  const line = talk();

  line.play();
  const first = line.asked().n;

  line.speaker.hush();
  line.speaker.resume();
  line.speaker.told({ type: "line", n: first, lost: true });
  expect(line.pieces).toEqual([]);
  line.speaker.told({ type: "line", n: line.asked().n, lost: true });
  expect(line.pieces).toEqual([["from", "/line", 0]]);
});

test("a line taken up with nothing left of it ends as that is told", () => {
  const line = talk();

  line.play();
  line.speaker.told({ type: "line", n: line.asked().n, ended: 960 });
  expect(line.told).toEqual(["ended"]);
});

test("a line told whole whose sound does not come is said in pieces, not taken for heard", () => {
  const line = talk();

  line.play();
  line.begins();
  line.speaker.told({ type: "line", n: line.asked().n, ended: (BEGAN + TICKS) >>> 0 });
  line.passes(STALL_MS);
  expect(line.pieces).toEqual([["from", "/line", 0]]);
  expect(line.told).toEqual([]);
});
