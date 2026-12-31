import { describe, expect, test } from "bun:test";
import { createMemoryHistory, createRouter } from "vue-router";

import { createWindowAsks } from "../../../apps/web/app/domain/asked-window";

// A window an address opens (docs/web.md, 「A window an address opens」): the address's keys are handed to the window
// and never stand in the history, so one press of back closes the window and none opens it again.

async function console(start = "/") {
  const history = createMemoryHistory();
  const router = createRouter({ history, routes: [{ path: "/:screen(.*)", component: {} }] });
  const asks = createWindowAsks(router);

  router.beforeEach((to, from) => asks.guard(to, from));
  await router.push(start);

  const at = (): string => router.currentRoute.value.fullPath;
  const step = (delta: number): Promise<void> =>
    new Promise((resolve) => {
      const stop = router.afterEach(() => {
        stop();
        resolve();
      });

      history.go(delta);
    });

  return { router, asks, at, step };
}

describe("a window an address asks for", () => {
  test("opens over the standing screen without a history entry, each time its link is pressed", async () => {
    const { router, asks, at, step } = await console("/before");

    await router.push("/screen");

    for (let press = 0; press < 2; press++) {
      await router.push("/screen?todo=7");

      expect(asks.take("todo")).toMatchObject({ path: "/screen", query: { todo: "7" }, cancelled: true });
      expect(asks.take("todo")).toBeNull();
      expect(at()).toBe("/screen");
    }

    await step(-1);

    expect(at()).toBe("/before");
  });

  test("is handed over once another screen it names has been reached, which stands without the keys", async () => {
    const { router, asks, at, step } = await console("/before");

    await router.push("/screen?tab=two&todo=7&secret=token&kind=api");

    expect(at()).toBe("/screen?tab=two");
    expect(asks.take("todo")).toMatchObject({ path: "/screen", query: { todo: "7" }, cancelled: false });
    expect(asks.take("secret")?.query).toEqual({ secret: "token", kind: "api" });

    await step(-1);

    expect(at()).toBe("/before");
  });

  test("is none where a step through the history lands on an address naming it", async () => {
    const { router, asks, at, step } = await console("/before");

    // An entry from before the keys were taken off addresses.
    router.options.history.push("/old?todo=7");
    await router.push("/screen");
    await step(-1);

    expect(at()).toBe("/old");
    expect(asks.take("todo")).toBeNull();
  });

  test("at the address a page is loaded at is handed over once the keys are off it", async () => {
    const { asks, at } = await console("/rooms/4?question=9");

    expect(at()).toBe("/rooms/4?question=9");

    await asks.openFromAddress();

    expect(at()).toBe("/rooms/4");
    expect(asks.take("question")?.query).toEqual({ question: "9" });
  });

  test("is let go of as the reader leaves its screen untaken, and a room's own keys are no window elsewhere", async () => {
    const { router, asks, at } = await console("/before");

    await router.push("/screen?todo=7");
    await router.push("/next?info=1");

    expect(at()).toBe("/next?info=1");
    expect(asks.take("todo")).toBeNull();
  });

  test("is let go of where another navigation takes its place before it arrives", async () => {
    const { router, asks, at } = await console("/before");
    let release = (): void => {};

    router.beforeEach((to) => (to.path === "/screen" ? new Promise<void>((resolve) => (release = resolve)) : undefined));

    const first = router.push("/screen?todo=7");
    await new Promise((resolve) => setTimeout(resolve));
    await router.push("/other");
    release();
    await first;

    expect(at()).toBe("/other");
    expect(asks.take("todo")).toBeNull();
  });
});
