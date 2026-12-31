import { describe, expect, test } from "bun:test";

import { givingWay, phoneSound } from "../../../apps/web/app/domain/phone-sound";

import type { SoundEvents, TalkSpeaker } from "../../../apps/web/app/domain/live-talk";
import type { KeeperElement, PhoneEvents } from "../../../apps/web/app/domain/phone-sound";

// Timers that run as the test passes their time.
function clock() {
  let now = 0;
  const due = new Set<{ at: number; run: () => void }>();

  return {
    after(ms: number, run: () => void) {
      const one = { at: now + ms, run };

      due.add(one);

      return () => void due.delete(one);
    },
    pass(ms: number) {
      const until = now + ms;

      for (;;) {
        const next = [...due].filter((one) => one.at <= until).sort((a, b) => a.at - b.at)[0];

        if (next === undefined) break;

        due.delete(next);
        now = next.at;
        next.run();
      }

      now = until;
    }
  };
}

// The element as the phone works it: its events come after the call that caused them, as a browser's do.
class Keeper implements KeeperElement {
  src = "";
  loop = false;
  paused = true;
  refuses = false;
  peak = 0.5;
  private readonly heard = new EventTarget();

  addEventListener(type: "play" | "pause", run: () => void, options: { signal: AbortSignal }): void {
    this.heard.addEventListener(type, run, options);
  }

  private tell(type: "play" | "pause"): void {
    queueMicrotask(() => this.heard.dispatchEvent(new Event(type)));
  }

  play(): Promise<void> {
    if (this.refuses) return Promise.reject(new Error("NotAllowedError"));

    this.paused = false;
    this.tell("play");

    return Promise.resolve();
  }

  pause(): void {
    if (this.paused) return;

    this.paused = true;
    this.tell("pause");
  }

  load(): void {}

  removeAttribute(): void {
    this.src = "";
  }

  // Whether Chrome's request for the phone's sound stands.
  get held(): boolean {
    return this.src !== "";
  }
}

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 10; turn++) await Promise.resolve();
};

function phone() {
  const time = clock();
  const element = new Keeper();
  const told: (string | number)[] = [];
  const events: PhoneEvents = { level: (level) => told.push(level), paused: () => told.push("paused"), resumed: () => told.push("resumed") };
  const page = { hidden: false };
  const sound = phoneSound(events, { keeper: () => ({ element, peak: () => element.peak }), after: time.after, hidden: () => page.hidden });

  return { time, element, told, page, sound };
}

describe("the phone's sound", () => {
  test("tells a pause of the phone's, and none of its own", async () => {
    const { element, told, sound } = phone();

    sound.hold();
    sound.letGo();
    sound.hold();
    await settle();

    expect(told).not.toContain("paused");

    element.pause();
    await settle();

    expect(told).toContain("paused");
    sound.close();
  });

  test("makes the request anew when the phone goes on, then tells it", async () => {
    const { time, element, told, sound } = phone();

    sound.hold();
    await settle();
    element.pause();
    await settle();
    void element.play();
    await settle();

    expect(element.held).toBe(false);
    expect(told).not.toContain("resumed");

    time.pass(300);

    expect(element.held).toBe(true);
    expect(told).toContain("resumed");
    sound.close();
  });

  test("keeps the request it has when the phone goes on with the page hidden", async () => {
    const { time, element, told, page, sound } = phone();

    sound.hold();
    await settle();
    time.pass(100);
    element.pause();
    await settle();
    page.hidden = true;
    void element.play();
    await settle();

    expect(element.held).toBe(true);
    expect(told).toContain("resumed");
    time.pass(300);
    expect(told.filter((one) => one === "resumed")).toHaveLength(1);
    sound.close();
  });

  test("takes a pause before it sounded on a hidden page for a refusal, and goes on without a request", async () => {
    const { element, told, page, sound } = phone();

    page.hidden = true;
    sound.hold();
    element.pause();
    await settle();

    expect(element.held).toBe(false);
    expect(told).not.toContain("paused");
    sound.close();
  });

  test("makes no request anew once let go", async () => {
    const { time, element, told, sound } = phone();

    sound.hold();
    await settle();
    element.pause();
    await settle();
    void element.play();
    await settle();
    sound.letGo();
    time.pass(1_000);

    expect(element.held).toBe(false);
    expect(told).not.toContain("resumed");
  });

  test("follows the volume the phone gives, passing over the loop's seam, and is whole again once let go", () => {
    const { time, element, told, sound } = phone();

    sound.hold();
    element.peak = 0.1;
    time.pass(100);
    element.peak = 0;
    time.pass(100);

    expect(told).toEqual([0.2]);

    sound.letGo();

    expect(told).toEqual([0.2, 1]);
  });

  test("goes on without a request where the element is refused", async () => {
    const { element, told, sound } = phone();

    element.refuses = true;
    sound.hold();
    await settle();
    element.refuses = false;
    sound.hold();

    expect(element.paused).toBe(false);
    expect(told).toEqual([]);
    sound.close();
  });
});

function talk() {
  const time = clock();
  const done: string[] = [];
  let line: SoundEvents | null = null;
  let events!: Omit<PhoneEvents, "level">;
  let held = false;
  const speaker: TalkSpeaker = {
    play: (url, said) => {
      line = said;
      done.push(`play ${url}`);
    },
    hush: () => done.push("hush"),
    resume: () => done.push("resume"),
    stop: () => done.push("stop"),
    heardSeconds: () => 0,
    lineSeconds: () => null,
    madeSeconds: () => 0,
    close: () => {}
  };
  const way = givingWay(
    speaker,
    (said) => {
      events = said;

      return { hold: () => (held = true), letGo: () => (held = false), close: () => {} };
    },
    time.after
  );
  const play = (url: string): void => way.play(url, { sounding: () => {}, ended: () => {}, failed: () => {} });

  return { time, done, way, play, phone: () => events, line: () => line!, held: () => held };
}

describe("a talk beside other sound", () => {
  test("holds the request while lines sound and lets it go a second after the last", () => {
    const { time, play, line, held } = talk();

    play("one");

    expect(held()).toBe(false);

    line().sounding();
    line().ended();
    time.pass(900);
    play("two");
    line().sounding();
    time.pass(5_000);

    expect(held()).toBe(true);

    line().ended();
    time.pass(1_000);

    expect(held()).toBe(false);
  });

  test("goes on only once neither the talk nor the phone holds the line", () => {
    const { done, way, play, phone, line } = talk();

    play("one");
    line().sounding();
    phone().paused();
    way.hush();
    done.length = 0;
    phone().resumed();

    expect(done).toEqual([]);

    way.resume();

    expect(done).toEqual(["resume"]);

    phone().paused();
    way.hush();
    done.length = 0;
    way.resume();

    expect(done).toEqual([]);

    phone().resumed();

    expect(done).toEqual(["resume"]);
  });

  test("holds a line begun under a phone pause, and keeps the request the phone answers to", () => {
    const { time, done, way, play, phone, line, held } = talk();

    play("one");
    line().sounding();
    phone().paused();
    way.stop();
    done.length = 0;
    play("two");
    time.pass(5_000);

    expect(done).toEqual(["play two", "hush"]);
    expect(held()).toBe(true);

    phone().resumed();

    expect(done).toEqual(["play two", "hush", "resume"]);
  });

  test("goes on by itself where the phone never says to", () => {
    const { time, done, play, phone, line, held } = talk();

    play("one");
    line().sounding();
    phone().paused();
    done.length = 0;
    time.pass(14_999);

    expect(done).toEqual([]);

    time.pass(1);

    expect(done).toEqual(["resume"]);
    expect(held()).toBe(false);
  });

  test("lets a request taken anew go where nothing is left to say", () => {
    const { time, play, phone, line, held } = talk();

    play("one");
    line().sounding();
    phone().paused();
    line().ended();
    phone().resumed();
    time.pass(1_000);

    expect(held()).toBe(false);
  });
});
