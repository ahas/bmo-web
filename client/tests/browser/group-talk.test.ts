import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chromium } from "playwright-core";

import { ACCOUNTS } from "../support/browser-console/accounts";
import { RECORD_CHAT } from "../support/browser-console/rooms";
import { TALK_TOKEN } from "../support/browser-console/talk";
import { BROWSER_HOOK_MS, touchReady } from "./touch";
import { wording } from "../../apps/web/shared/wording";

import type { Browser, Page } from "playwright-core";

// A talk of several reached by its participation link (docs/web.md, 「The talk of several」): someone signed out sits
// by it and their microphone reaches the receiver, the looks switch without leaving the talk and the choice is kept,
// and a link cancelled lets nobody in. The console is the one in BMO_CONSOLE_TEST_URL; without it the file skips.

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
  // The seat is marked speaking only once its sound has reached the receiver.
  await page.locator("[data-talk-seat][data-speaking]").waitFor({ timeout: 60_000 });
}

async function lookAt(page: Page, look: string, words: string): Promise<void> {
  await page.getByRole("button", { name: wording("room.label.talk_look") }).click();
  await page.getByRole("menuitemcheckbox", { name: words }).click();
  await page.locator(`[data-talk-look="${look}"]`).waitFor();
  await page.locator("[data-talk-seat][data-speaking]").waitFor();
}

describe.skipIf(!origin || !touchReady())("a talk of several by its link", () => {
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
