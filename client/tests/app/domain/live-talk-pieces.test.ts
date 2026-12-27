import { expect, test } from "bun:test";

import { PIECE_RATE, pieceSpeaker, wavDecoder } from "../../../apps/web/app/domain/live-talk-pieces";

import type { TalkSpeaker } from "../../../apps/web/app/domain/live-talk";

// A tenth of a second, as one page of the engine's sound holds.
const PAGE = PIECE_RATE / 10;
// What is scheduled reaches the ear this long after its time on the clock.
const DELAY = 0.1;

// A clock of its own, on which each scheduled piece sounds until it ends or is stopped.
function sounds() {
  let now = 0;
  const scheduled: { at: number; samples: Float32Array; cut: number; ended: () => void; done: boolean }[] = [];
  const output = {
    now: () => now,
    heard: () => now - DELAY,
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
    at: () => now,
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
function talk({ type = "audio/ogg", place, element: hasElement = true }: { type?: string; place?: (now: number) => number; element?: boolean } = {}) {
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
    decoder: (said) =>
      said === "audio/ogg"
        ? Promise.resolve({
            decode: async () => Float32Array.from({ length: PAGE }, () => decoded++),
            flush: async () => new Float32Array(0),
            free: () => {}
          })
        : null,
    output: clock.output,
    ...(hasElement && { whole: element })
  });
  const settle = () => new Promise((done) => setImmediate(done));

  speaker.play("/line", { sounding: () => told.push("sounding"), ended: () => told.push("ended"), failed: () => told.push("failed"), dry: () => told.push("dry") }, place && (() => place(clock.at())));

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
  expect(line.told).toEqual(["sounding", "dry"]);
  expect(line.speaker.dry).toBe(1);
  await line.come(1);
  expect(line.told).toEqual(["sounding", "dry", "sounding"]);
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
  const line = talk({ type: "audio/wav" });

  line.speaker.hush();
  await line.settle();
  line.speaker.resume();
  line.speaker.stop();
  expect(line.whole).toEqual(["play /line", "hush", "resume", "stop"]);
});

// The sample heard first where the line is to be heard at `second` of it as it is scheduled.
const sampleAt = (second: number): number => Math.round((second + 0.02 + DELAY) * PIECE_RATE);

test("a placed line that starts late sounds from where it is heard elsewhere, gathering nothing", async () => {
  const line = talk({ place: (now) => now + 0.25 });

  await line.come(3);
  expect(line.told).toEqual([]);
  await line.come(1);
  expect(line.told).toEqual(["sounding"]);
  line.pass(0.04);
  expect(line.heard()[0]).toBe(sampleAt(0.25));
});

test("a placed line whose sound ran out comes back at its place", async () => {
  const line = talk({ place: (now) => now });

  await line.come(2);
  line.pass(0.5);
  await line.come(8);
  line.pass(0.05);
  expect(line.heard().find((sample) => sample >= 2 * PAGE)).toBe(sampleAt(0.5));
  expect(line.speaker.dry).toBe(1);
});

test("a placed line is put again only once it has drifted over 20 ms", async () => {
  let ahead = 0;
  const line = talk({ place: (now) => now + ahead });

  await line.come(10);
  line.pass(0.1);
  ahead = 0.01;
  line.speaker.resume();
  expect(line.told).toEqual(["sounding"]);
  ahead = 0.5;
  line.speaker.resume();
  expect(line.told).toEqual(["sounding", "sounding"]);
  line.pass(0.04);
  expect(line.heard().at(-1)).toBeGreaterThanOrEqual(sampleAt(0.6));
});

test("a placed line already over elsewhere ends without sounding", async () => {
  const line = talk({ place: () => 5 });

  await line.come(2);
  await line.close();
  expect(line.told).toEqual(["ended"]);
  expect(line.heard()).toEqual([]);
});

test("a line with neither a decoder nor an element fails", async () => {
  const line = talk({ type: "audio/wav", element: false });

  await line.settle();
  expect(line.told).toEqual(["failed"]);
});

test("a 24 kHz WAV cut at odd bytes is decoded whole at 48 kHz", async () => {
  const samples = Array.from({ length: 100 }, (_, at) => (at - 50) * 300);
  const sound = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(sound.buffer);

  view.setUint16(22, 1, true);
  view.setUint32(24, 24_000, true);
  view.setUint16(34, 16, true);
  samples.forEach((sample, at) => view.setInt16(44 + at * 2, sample, true));

  const decoder = wavDecoder();
  const out: number[] = [];
  let from = 0;

  for (const to of [1, 30, 45, 46, 99, sound.length]) {
    out.push(...(await decoder.decode(sound.subarray(from, to))));
    from = to;
  }

  out.push(...(await decoder.flush()));

  const doubled = samples.flatMap((sample, at) => [sample / 0x8000, (sample + (samples[at + 1] ?? sample)) / 2 / 0x8000]);

  expect(out).toEqual(doubled.map((one) => Math.fround(one)));
});

// A line asked again after each way it broke, every answer counting its own samples from its start.
function broken(answers: (number | "lost" | { pages: number; breaks: boolean })[]) {
  const clock = sounds();
  const told: string[] = [];
  let asked = 0;
  const speaker = pieceSpeaker({
    fetch: async () => {
      const answer = answers[asked++] ?? 404;

      if (answer === "lost") throw new Error("connection refused");
      if (typeof answer === "number") return new Response(null, { status: answer });

      let left = answer.pages;

      return new Response(
        new ReadableStream({
          pull: (controller) => {
            if (left-- > 0) controller.enqueue(new Uint8Array(1));
            else if (answer.breaks) controller.error(new Error("cut"));
            else controller.close();
          }
        }),
        { headers: { "content-type": "audio/ogg" } }
      );
    },
    decoder: () => {
      let decoded = 0;

      return Promise.resolve({
        decode: async () => Float32Array.from({ length: PAGE }, () => decoded++),
        flush: async () => new Float32Array(0),
        free: () => {}
      });
    },
    output: clock.output,
    pause: async () => {}
  });

  speaker.play("/line", { sounding: () => {}, ended: () => told.push("ended"), failed: () => told.push("failed") });

  return {
    ...clock,
    told,
    asked: () => asked,
    async read() {
      for (let turn = 0; turn < 50; turn++) await new Promise((done) => setImmediate(done));

      clock.pass(10);
    }
  };
}

test("a line broken off is asked again and goes on, nothing left out or said twice", async () => {
  const line = broken([{ pages: 3, breaks: true }, "lost", 404, 503, { pages: 5, breaks: false }]);

  await line.read();
  await line.read();
  expect(line.asked()).toBe(5);
  expect(line.heard()).toEqual(Array.from({ length: 5 * PAGE }, (_, at) => at));
  expect(line.told).toEqual(["ended"]);
});

test("a line that does not come back is given up, and one refused is not asked again", async () => {
  const gone = broken([]);
  const refused = broken([403]);

  await gone.read();
  await refused.read();
  expect([gone.asked(), gone.told]).toEqual([21, ["failed"]]);
  expect([refused.asked(), refused.told]).toEqual([1, ["failed"]]);
});
