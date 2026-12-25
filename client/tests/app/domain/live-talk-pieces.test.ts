import { expect, test } from "bun:test";

import { PIECE_RATE, pieceSpeaker } from "../../../apps/web/app/domain/live-talk-pieces";

import type { TalkSpeaker } from "../../../apps/web/app/domain/live-talk";

// A tenth of a second, as one page of the engine's sound holds.
const PAGE = PIECE_RATE / 10;

// A clock of its own, on which each scheduled piece sounds until it ends or is stopped.
function sounds() {
  let now = 0;
  const scheduled: { at: number; samples: Float32Array; cut: number; ended: () => void; done: boolean }[] = [];
  const output = {
    now: () => now,
    piece(samples: Float32Array<ArrayBuffer>) {
      const one = { at: 0, samples, cut: Infinity, ended: () => {}, done: false };

      return {
        duration: samples.length / PIECE_RATE,
        start(at: number, ended: () => void) {
          scheduled.push(Object.assign(one, { at, ended }));
        },
        stop() {
          one.cut = now;
          one.done = true;
        }
      };
    }
  };

  return {
    output,
    pass(seconds: number) {
      now += seconds;

      for (const one of scheduled) {
        if (one.done || one.at + one.samples.length / PIECE_RATE > now + 1e-9) continue;

        one.done = true;
        one.ended();
      }
    },
    // The samples that have sounded, in the order of their sounding.
    heard: () => scheduled.flatMap((one) => [...one.samples.subarray(0, Math.max(0, Math.round((Math.min(now, one.cut) - one.at) * PIECE_RATE)))])
  };
}

// A line whose bytes each decode to one page of samples numbered in turn.
function talk(type = "audio/ogg") {
  const clock = sounds();
  const told: string[] = [];
  const whole: string[] = [];
  let body!: ReadableStreamDefaultController<Uint8Array>;
  let decoded = 0;
  const element: TalkSpeaker = {
    play: (url) => void whole.push(`play ${url}`),
    hush: () => void whole.push("hush"),
    resume: () => void whole.push("resume"),
    stop: () => void whole.push("stop"),
    heardSeconds: () => 0,
    close: () => {}
  };
  const speaker = pieceSpeaker({
    fetch: async () => new Response(new ReadableStream({ start: (controller) => void (body = controller) }), { headers: { "content-type": type } }),
    decoder: async () => ({
      decode: async () => Float32Array.from({ length: PAGE }, () => decoded++),
      flush: async () => new Float32Array(0),
      free: () => {}
    }),
    output: clock.output,
    whole: element
  });
  const settle = () => new Promise((done) => setImmediate(done));

  speaker.play("/line", { sounding: () => told.push("sounding"), ended: () => told.push("ended"), failed: () => told.push("failed") });

  return {
    ...clock,
    speaker,
    told,
    whole,
    settle,
    async come(pages: number) {
      await settle();

      for (let at = 0; at < pages; at++) body.enqueue(new Uint8Array(1));

      await settle();
    },
    async close() {
      body.close();
      await settle();
    },
    all: () => Array.from({ length: decoded }, (_, at) => at)
  };
}

test("a line sounds from its first 0.2 s, long before it has wholly come", async () => {
  const line = talk();

  await line.come(1);
  expect(line.told).toEqual([]);
  await line.come(1);
  expect(line.told).toEqual(["sounding"]);
  await line.come(1);
  await line.close();
  line.pass(1);
  expect(line.told).toEqual(["sounding", "ended"]);
  expect(line.heard()).toEqual(line.all());
});

test("a held line goes on from where it stood, with nothing left out or said twice", async () => {
  const line = talk();

  await line.come(3);
  line.pass(0.17);
  line.speaker.hush();
  expect(line.speaker.heardSeconds()).toBeCloseTo(0.15);
  await line.come(2);
  line.pass(1);
  expect(line.speaker.heardSeconds()).toBeCloseTo(0.15);
  line.speaker.resume();
  await line.close();
  line.pass(1);
  expect(line.heard()).toEqual(line.all());
  expect(line.told).toEqual(["sounding", "sounding", "ended"]);
});

test("a line held before its first sound stays silent until it is let go on", async () => {
  const line = talk();

  line.speaker.hush();
  await line.come(3);
  line.pass(1);
  expect(line.told).toEqual([]);
  expect(line.heard()).toEqual([]);
  line.speaker.resume();
  expect(line.told).toEqual(["sounding"]);
});

test("a line whose sound ran out gathers 0.4 s before it goes on, and the gap is counted", async () => {
  const line = talk();

  await line.come(2);
  line.pass(0.5);
  await line.come(3);
  expect(line.told).toEqual(["sounding"]);
  expect(line.speaker.dry).toBe(1);
  await line.come(1);
  expect(line.told).toEqual(["sounding", "sounding"]);
  await line.close();
  line.pass(1);
  expect(line.heard()).toEqual(line.all());
});

test("a line that only closes after its last sound ended ran no gap", async () => {
  const line = talk();

  await line.come(2);
  line.pass(0.5);
  await line.close();
  expect(line.told).toEqual(["sounding", "ended"]);
  expect(line.speaker.dry).toBe(0);
});

test("a line let go sounds no more", async () => {
  const line = talk();

  await line.come(3);
  line.pass(0.12);
  line.speaker.stop();
  await line.close().catch(() => {});
  line.pass(1);
  expect(line.heard().length).toBe(Math.round(0.1 * PIECE_RATE));
  expect(line.told).toEqual(["sounding"]);
});

test("a sound that is no Ogg/Opus is left to the element, held where the line was", async () => {
  const line = talk("audio/wav");

  line.speaker.hush();
  await line.settle();
  line.speaker.resume();
  line.speaker.stop();
  expect(line.whole).toEqual(["play /line", "hush", "resume", "stop"]);
});
