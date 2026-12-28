import { expect, mock, test } from "bun:test";

// The list of screens read again on the console's word (docs/web.md, 「Screens a unit brings」): a read that fails is
// tried again, but not without end.

mock.module("#console-shared", () => ({ shared: { vue: async () => ({ ref: 1 }) } }));

const { rereading } = await import("../../../apps/web/app/domain/live-screens");

// A clock the test turns: what waits on it runs only when fired.
function clock() {
  const waiting = new Set<() => void>();

  return {
    waiting,
    later: (run: () => void) => {
      waiting.add(run);

      return () => void waiting.delete(run);
    },
    fire: () => {
      for (const run of [...waiting]) {
        waiting.delete(run);
        run();
      }
    }
  };
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
}

async function fireAll(timer: ReturnType<typeof clock>): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) {
    timer.fire();
    await settle();
  }
}

test("a read that keeps failing is tried five more times, and a new word counts afresh", async () => {
  const timer = clock();
  let reads = 0;
  const reading = rereading(async () => ((reads += 1), false), timer.later);

  reading.word();
  await settle();
  await fireAll(timer);
  expect(reads).toBe(6);

  reading.word();
  await settle();
  await fireAll(timer);
  expect(reads).toBe(12);
});

test("a read that succeeds is not tried again, and a stopped one reads no more", async () => {
  const timer = clock();
  let reads = 0;
  const reading = rereading(async () => ++reads > 1, timer.later);

  reading.word();
  await settle();
  await fireAll(timer);
  expect(reads).toBe(2);
  expect(timer.waiting.size).toBe(0);

  const failing = rereading(async () => ((reads += 1), false), timer.later);

  failing.word();
  await settle();
  failing.stop();
  await fireAll(timer);
  failing.word();
  await settle();
  expect(reads).toBe(3);
});
