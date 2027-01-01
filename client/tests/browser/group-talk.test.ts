import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chromium } from "playwright-core";

import { ACCOUNTS } from "../support/browser-console/accounts";
import { RECORD_CHAT } from "../support/browser-console/rooms";
import { TALK_TOKEN } from "../support/browser-console/talk";
import { BROWSER_HOOK_MS, touchReady } from "./touch";
import { wording } from "../../apps/web/shared/wording";

import type { Browser, Page, WebSocket } from "playwright-core";

// A talk of several (docs/web.md, 「The talk of several」, 「Live talk」). By its participation link someone signed out
// sits and their microphone reaches the receiver, the looks switch without leaving the talk and the choice is kept, and
// a link cancelled lets nobody in. Opened in a room by a signed-in person, it goes on over one socket as they move
// about the console, and as the frame it was asked in is taken away. The console is the one in BMO_CONSOLE_TEST_URL;
// without it the file skips.

const origin = process.env.BMO_CONSOLE_TEST_URL;
const TEST_MS = 180_000;

let browser: Browser | null = null;

beforeAll(async () => {
  if (!origin || !touchReady()) return;

  browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
}, BROWSER_HOOK_MS);

afterAll(async () => {
  await browser?.close();
}, BROWSER_HOOK_MS);

async function sit(page: Page): Promise<void> {
  await page.getByLabel(wording("room.label.talk_name")).fill("visitor");
  await page.getByRole("button", { name: wording("room.action.talk_join"), exact: true }).click();
  // A seat is marked speaking only once sound has reached the receiver and come back.
  await page.locator("[data-talk-seat][data-speaking]").first().waitFor({ timeout: 60_000 });
}

async function lookAt(page: Page, look: string, words: string): Promise<void> {
  await page.getByRole("button", { name: wording("room.label.talk_look") }).click();
  await page.getByRole("menuitemcheckbox", { name: words }).click();
  await page.locator(`[data-talk-look="${look}"]`).waitFor();
  await page.locator("[data-talk-seat][data-speaking]").first().waitFor();
}

describe.skipIf(!origin || !touchReady())("a talk of several by its link", () => {
  test("opens and plays the other seat over the websocket where UDP does not connect", async () => {
    const context = await browser!.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block", reducedMotion: "reduce", permissions: ["microphone"] });
    const page = await context.newPage();
    let offered = false;

    page.on("websocket", (socket) => socket.on("framesent", ({ payload }) => (offered ||= typeof payload === "string" && payload.includes('"offer"'))));
    await page.goto(`${origin}/talk/${TALK_TOKEN}`, { waitUntil: "load" });
    await sit(page);
    // Past the time the browser waits for the connection, the other seat is still heard.
    await page.waitForTimeout(6000);
    await page.locator("[data-talk-seat][data-speaking]", { hasText: "tester" }).waitFor();
    expect(offered).toBe(true);
    expect(await page.locator("[data-talk-road]").innerText()).toBe(wording("room.label.talk_road_websocket"));
    await context.close();
  }, TEST_MS);

  test("is joined signed out, keeps the chosen look and closes with its link", async () => {
    const context = await browser!.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block", reducedMotion: "reduce", permissions: ["microphone"] });
    const page = await context.newPage();

    await page.goto(`${origin}/talk/${TALK_TOKEN}`, { waitUntil: "load" });
    await sit(page);
    await page.locator('[data-talk-look="tiles"]').waitFor();
    await lookAt(page, "rows", wording("room.label.talk_look_rows"));
    await lookAt(page, "strip", wording("room.label.talk_look_strip"));
    await lookAt(page, "tiles", wording("room.label.talk_look_tiles"));
    await lookAt(page, "strip", wording("room.label.talk_look_strip"));

    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload({ waitUntil: "load" });
    await sit(page);
    expect(await page.locator("[data-talk]").getAttribute("data-talk-look")).toBe("strip");

    const [name, password] = ACCOUNTS[0]!;
    const login = await fetch(`${origin}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, password }) });

    expect(login.ok).toBe(true);

    const cancelled = await fetch(`${origin}/api/rooms/${RECORD_CHAT}/group-talks/5/links/1`, {
      method: "DELETE",
      headers: { cookie: login.headers.get("set-cookie")!.split(";")[0]!, origin: new URL(origin!).origin }
    });

    expect(cancelled.status).toBe(200);
    await page.reload({ waitUntil: "load" });
    await page.getByText(wording("room.message.talk_link_gone")).waitFor({ timeout: 60_000 });
    await context.close();
  }, TEST_MS);
});

async function signedIn(): Promise<{ name: string; value: string }> {
  const [name, password] = ACCOUNTS[0]!;
  const login = await fetch(`${origin}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, password }) });

  expect(login.ok).toBe(true);

  const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
  const at = cookie.indexOf("=");

  return { name: cookie.slice(0, at), value: cookie.slice(at + 1) };
}

// Sound heard from another seat, so the talk's socket carries both ways.
const heard = (socket: WebSocket): Promise<unknown> => socket.waitForEvent("framereceived", { predicate: (frame) => typeof frame.payload !== "string" });

describe.skipIf(!origin || !touchReady())("a signed-in person's talk of several", () => {
  test("goes on as they move about the console and as the frame it was asked in goes, until they leave it", async () => {
    const context = await browser!.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block", reducedMotion: "reduce", permissions: ["microphone"] });

    await context.addCookies([{ ...(await signedIn()), url: origin! }]);

    const page = await context.newPage();
    const sockets: WebSocket[] = [];

    page.on("websocket", (socket) => {
      if (socket.url().includes("/group-talk?") && !socket.url().includes("leaving=1")) sockets.push(socket);
    });

    const small = page.locator("[data-talk-window]");
    const room = `${new URL(origin!).pathname.replace(/\/$/, "")}/rooms/${RECORD_CHAT}`;
    const elsewhere = () => page.locator(`a[href="${room.replace(/rooms\/-?\d+$/, "db")}"]`).first().click();
    // Named for inviting where the room has other people.
    const talkButton = new RegExp(`^(${wording("room.action.live_talk")}|${wording("room.action.talk_invite")})$`);
    const shrink = () => page.getByRole("button", { name: wording("room.action.live_shrink"), exact: true }).click();
    const goesOn = async (): Promise<void> => {
      expect(sockets).toHaveLength(1);
      expect(sockets[0]!.isClosed()).toBe(false);
      await heard(sockets[0]!);
    };

    await page.goto(`${origin}/rooms/${RECORD_CHAT}`, { waitUntil: "load" });
    await page.getByRole("button", { name: talkButton }).click();
    await page.locator("[data-talk-seat][data-speaking]").first().waitFor({ timeout: 60_000 });
    await shrink();
    await elsewhere();
    await small.waitFor();
    await goesOn();

    // The window's mute press reaches the talk's seat.
    await small.getByRole("button", { name: wording("room.action.talk_mute"), exact: true }).click();
    await small.getByRole("button", { name: wording("room.action.talk_unmute"), exact: true }).click();
    await small.getByRole("button", { name: wording("room.action.talk_mute"), exact: true }).waitFor();

    await page.goBack();
    await small.waitFor({ state: "detached" });
    await goesOn();

    // An address no screen stands at, moved to inside the console.
    await page.evaluate((to) => {
      // Vue hangs the app on its mount element, which no type says.
      const root = document.querySelector("#__nuxt") as Element & { __vue_app__: { config: { globalProperties: { $router: { push: (to: string) => unknown } } } } };

      root.__vue_app__.config.globalProperties.$router.push(to);
    }, "/no-such-screen");
    await page.getByText(wording("common.message.page_not_found")).waitFor();
    await small.waitFor();
    await goesOn();
    await page.goBack();
    await small.waitFor({ state: "detached" });

    await elsewhere();
    await small.getByRole("button", { name: wording("room.action.live_enlarge"), exact: true }).click();
    await page.locator("[data-talk]").waitFor();
    await small.waitFor({ state: "detached" });
    await goesOn();

    await shrink();
    await elsewhere();
    await small.getByRole("button", { name: wording("room.action.talk_leave"), exact: true }).click();
    await small.waitFor({ state: "detached" });

    sockets.length = 0;
    await page.evaluate((address) => {
      const frame = document.createElement("iframe");

      frame.id = "framed-room";
      frame.allow = "microphone; autoplay";
      frame.src = address;
      frame.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:1000";
      document.body.append(frame);
    }, `${origin}/rooms/${RECORD_CHAT}?embed=1`);

    const framed = page.frameLocator("#framed-room");

    await framed.getByRole("button", { name: talkButton }).click();
    await framed.locator("[data-talk-seat][data-speaking]").first().waitFor({ timeout: 60_000 });
    await page.locator("#framed-room").evaluate((frame) => frame.remove());
    await small.waitFor();
    await goesOn();
    await small.getByRole("button", { name: wording("room.action.talk_leave"), exact: true }).click();
    await small.waitFor({ state: "detached" });
    await context.close();
  }, TEST_MS);
});
