import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chromium } from "playwright-core";

import { wording } from "../../apps/web/shared/wording";
import { BROWSER_HOOK_MS, touchReady } from "./touch";

import type { Browser, Locator, Page } from "playwright-core";

// The pages that stand with no sign-in load for a browser holding no session (docs/web.md, 「Access」 and 「Pages
// with no sign-in」): the door answers a request nobody signed in with 401 before any route runs, so a page that
// stands before a login must carry its own card and ask nothing the door refuses. Each page is opened in a fresh
// cookie-less context, and the load is watched: the browser stays on the page it asked for, never bounced to the
// login, and no call this console answers comes back 401. It drives the console tests/support/browser-console.ts
// stands up; the suite stands up no console, so there it skips.

const origin = process.env.BMO_CONSOLE_TEST_URL;
// A token-shaped path for the join page and an unused one for the link pages: each page still draws its card where
// the token reads as gone, which is the page standing unsigned, not the door refusing it.
const JOIN_TOKEN = "ab".repeat(24);

// A page with no sign-in, its address and the locator its own card stands on once drawn.
const PAGES: readonly [string, string, (page: import("playwright-core").Page) => import("playwright-core").Locator][] = [
  ["login", "/login", (page) => page.locator("#login-form")],
  ["a forgotten password asked", "/forgot-password", (page) => page.locator("#forgot-form")],
  ["a reset link read", "/reset-password?token=unused-reset-token", (page) => page.locator("[data-reset-gone]")],
  ["an email's link used", "/verify-email?token=unused-verify-token", (page) => page.locator("[data-verify-failed]")],
  ["an invitation opened", `/join/${JOIN_TOKEN}`, (page) => page.getByText(wording("join.title.create"), { exact: true })]
];

let browser: Browser | null = null;

beforeAll(async () => {
  if (!origin || !touchReady()) return;

  browser = await chromium.launch();
}, BROWSER_HOOK_MS);

afterAll(async () => {
  await browser?.close();
}, BROWSER_HOOK_MS);

describe.skipIf(!origin || !touchReady())("the pages that stand with no sign-in", () => {
  for (const [name, path, card] of PAGES) {
    test(`${name} draws its card with no session and asks nothing the door refuses`, async () => {
      const context = await browser!.newContext({ viewport: { width: 1280, height: 900 }, locale: "ko-KR", serviceWorkers: "block", reducedMotion: "reduce" });
      const page = await context.newPage();
      const refused: string[] = [];

      page.on("response", (response) => {
        const url = new URL(response.url());

        if (url.origin === origin && url.pathname.includes("/api/") && response.status() === 401) refused.push(url.pathname);
      });

      await page.goto(`${origin}${path}`, { waitUntil: "load", timeout: 120_000 });
      await page.waitForFunction(() => window.useNuxtApp?.().isHydrating === false, null, { timeout: 30_000 });

      // The page stands where it was asked, not bounced to the login the door would otherwise lead to.
      expect(new URL(page.url()).pathname.endsWith(path.split("?")[0] ?? path)).toBe(true);

      // Its own card is drawn, and no call this console answers came back 401.
      await card(page).first().waitFor({ timeout: 20_000 });
      expect(refused).toEqual([]);

      await context.close();
    }, 180_000);
  }
});
