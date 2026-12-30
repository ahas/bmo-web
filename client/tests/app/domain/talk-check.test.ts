import { afterAll, describe, expect, test } from "bun:test";
import { effectScope } from "vue";

import { askTalkLink, TALK_CHECK_WAIT_MS, useTalkCheck } from "../../../apps/web/app/domain/talk-check";

// The repeated check of whether a talk can be joined, with the timers and the page stood in.

function checking() {
  const timers: { ms: number; run: () => void }[] = [];
  const asks: { answer: (found: string) => void; fail: () => void; signal: AbortSignal }[] = [];
  let woke: (() => void) | undefined;
  let hidden = false;
  const scope = effectScope();
  const check = scope.run(() =>
    useTalkCheck<string>(
      (signal) => new Promise((answer, reject) => asks.push({ answer, signal, fail: () => reject(new Error("down")) })),
      {
        after: (ms, run) => {
          const timer = { ms, run };

          timers.push(timer);

          return () => void (timers.includes(timer) && timers.splice(timers.indexOf(timer), 1));
        },
        page: () => ({ hidden }),
        wakes: (run) => {
          woke = run;

          return () => (woke = undefined);
        }
      }
    )
  )!;
  const fire = (): number => {
    const { ms, run } = timers.shift()!;

    run();

    return ms;
  };

  return { check, asks, timers, fire, scope, wake: () => woke?.(), watched: () => woke !== undefined, hide: (on: boolean) => (hidden = on) };
}

const answered = () => new Promise<void>((done) => queueMicrotask(done));

describe("the check of a talk that repeats itself", () => {
  test("asks again by itself after a failure, waiting longer each time, until an answer settles it", async () => {
    const { check, asks, timers, fire, watched } = checking();

    check.check();
    expect(check.stage.value).toBe("checking");

    const waits: number[] = [];

    for (let at = 0; at < 6; at++) {
      asks[at]!.fail();
      await answered();
      expect([check.stage.value, check.asking.value]).toEqual(["unchecked", false]);
      waits.push(fire());
      expect([check.stage.value, check.asking.value]).toEqual(["unchecked", true]);
    }
    expect(waits).toEqual([3_000, 6_000, 12_000, 24_000, 30_000, 30_000]);

    asks[6]!.answer("open");
    await answered();
    expect([check.stage.value, check.found.value]).toEqual(["settled", "open"]);
    expect([timers.length, watched(), asks.length]).toEqual([0, false, 7]);
  });

  test("takes silence as unchecked and drops the answer that comes after", async () => {
    const { check, asks, fire } = checking();

    check.check();
    expect(fire()).toBe(TALK_CHECK_WAIT_MS);
    expect(check.stage.value).toBe("unchecked");
    expect(asks[0]!.signal.aborted).toBe(true);

    asks[0]!.answer("closed");
    await answered();
    expect([check.stage.value, check.found.value]).toEqual(["unchecked", null]);
  });

  test("drops the answer to an ask another replaced, and is asked by hand from the start of the waits", async () => {
    const { check, asks, fire } = checking();

    check.check();
    asks[0]!.fail();
    await answered();
    fire();
    check.check();
    asks[1]!.answer("closed");
    await answered();
    expect(check.stage.value).toBe("unchecked");

    asks[2]!.fail();
    await answered();
    expect(fire()).toBe(3_000);
  });

  test("asks nothing while the page is hidden, and at once when it wakes", async () => {
    const { check, asks, fire, wake, hide } = checking();

    check.check();
    asks[0]!.fail();
    await answered();
    hide(true);
    fire();
    wake();
    expect(asks.length).toBe(1);

    hide(false);
    wake();
    wake();
    expect(asks.length).toBe(2);
  });

  test("ends with its scope", async () => {
    const { check, asks, timers, scope, watched } = checking();

    check.check();
    asks[0]!.fail();
    await answered();
    scope.stop();
    check.check();

    expect([asks.length, timers.length, watched()]).toEqual([1, 0, false]);
  });
});

describe("how a talk link stands", () => {
  const realFetch = globalThis.fetch;

  afterAll(() => {
    globalThis.fetch = realFetch;
  });

  const standing = (answer: Response) => {
    globalThis.fetch = (async () => answer) as unknown as typeof fetch;

    return askTalkLink("https://console.example.test/api/talk-links/5a");
  };
  const refused = (status: number, code: string | null) => Response.json({ message: "refused-a", data: { code } }, { status });

  test("is open by an answer that says who reads it, closed or over by the refusal's code alone", async () => {
    expect(await standing(Response.json({ signedIn: false }))).toBe("open");
    expect(await standing(refused(404, "no-link"))).toBe("closed");
    expect(await standing(refused(404, "no-talk"))).toBe("over");
  });

  test("is not told by a 404 with no code, a failing server or a page in the answer's place", async () => {
    for (const answer of [refused(404, null), refused(503, null), new Response("<!doctype html>"), Response.json({ other: true })]) {
      await expect(standing(answer)).rejects.toThrow();
    }
  });
});
