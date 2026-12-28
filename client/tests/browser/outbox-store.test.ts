import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chromium } from "playwright-core";
import type { Browser, Page } from "playwright-core";
import { BROWSER_HOOK_MS, touchReady } from "./touch";
import KO from "../fixtures/browser/outbox-store.test.ko.json";

import type { OutboxState } from "../../apps/web/app/domain/outbox";

// The lines on their way outlive the page (docs/web.md, the room screen's section on what the browser keeps): kept in the browser's own
// database, a reload puts each back in its order and its state, its file with it, and a line the page
// let go of is gone from it. IndexedDB is an origin's, so the page is served from one rather than set
// as content.
const ready = touchReady();
const built = ready ? await Bun.build({ entrypoints: [new URL("../support/outbox-page.ts", import.meta.url).pathname], target: "browser" }) : null;
const script = built === null ? "" : (await Promise.all(built.outputs.map((output) => output.text()))).join("\n");

let browser: Browser | null = null;
let server: ReturnType<typeof Bun.serve> | null = null;
let page: Page;

beforeAll(async () => {
  if (!ready) {
    return;
  }

  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (request) =>
      new URL(request.url).pathname === "/page.js"
        ? new Response(script, { headers: { "content-type": "text/javascript" } })
        : new Response('<!doctype html><script type="module" src="/page.js"></script>', { headers: { "content-type": "text/html" } })
  });
  browser = await chromium.launch();
  page = await browser.newPage();
}, BROWSER_HOOK_MS);

afterAll(async () => {
  await browser?.close();
  server?.stop(true);
}, BROWSER_HOOK_MS);

async function opened(): Promise<void> {
  await page.goto(`http://127.0.0.1:${server?.port}/`);
  await page.waitForFunction(() => "kept" in window);
}

interface Line {
  key: string;
  sendKey: string;
  text: string;
  state: string;
  messageId: string | null;
  file: { key: string; name: string; type: string; body: string } | null;
}

// What a fresh page's store gives back for a room, the files read back to their words.
async function loaded(chatId: number): Promise<Line[]> {
  return page.evaluate(async (chatId) => {
    const items = await window.kept.outboxStore(window.kept.rethrown, () => null).load(chatId);

    return Promise.all(
      items.map(async (held) => ({
        key: held.key,
        sendKey: held.sendKey,
        text: held.text,
        state: held.state,
        messageId: held.messageId,
        file: held.file === null ? null : { key: held.file.key, name: held.file.file.name, type: held.file.file.type, body: await held.file.file.text() }
      }))
    );
  }, chatId);
}

// Saves the room's lines as a page would, each change once more after the one before.
async function saved(chatId: number, steps: { key: string; state: OutboxState; messageId: string | null; withFile?: boolean }[][]): Promise<void> {
  await page.evaluate(
    async ({ chatId, steps, words }) => {
      const store = window.kept.outboxStore(window.kept.rethrown);

      for (const step of steps) {
        await store.save(
          chatId,
          step.map((line) => ({
            key: line.key,
            sendKey: `send-${line.key}`,
            text: `${words.text}${line.key}`,
            mentions: [],
            file: line.withFile === true ? { key: `picked-${line.key}`, file: new File([`${words.file}${line.key}`], `${line.key}.png`, { type: "image/png" }), previewUrl: null } : null,
            startedAt: 100,
            state: line.state,
            reason: null,
            messageId: line.messageId,
            reply: null
          }))
        );
      }
    },
    // The page runs on its own, so the words a line is made of are handed to it.
    { chatId, steps, words: { text: KO.line_82, file: KO.line_83 } }
  );
}

describe.skipIf(!ready)("the lines a room keeps in the browser", () => {
  test("come back after a reload in their order and state, each file with them, and the dropped ones do not", async () => {
    await opened();
    await saved(-5, [
      [
        { key: "a", state: "sending", messageId: null },
        { key: "b", state: "waiting", messageId: null, withFile: true },
        { key: "c", state: "failed", messageId: null }
      ],
      [
        { key: "a", state: "sending", messageId: "41" },
        { key: "b", state: "waiting", messageId: null, withFile: true }
      ]
    ]);
    await saved(-6, [[{ key: "other", state: "sending", messageId: null }]]);

    await page.reload();
    await page.waitForFunction(() => "kept" in window);

    expect(await loaded(-5)).toEqual([
      { key: "a", sendKey: "send-a", text: KO.line_118, state: "sending", messageId: "41", file: null },
      { key: "b", sendKey: "send-b", text: KO.line_119, state: "waiting", messageId: null, file: { key: "picked-b", name: "b.png", type: "image/png", body: KO.line_119_2 } }
    ]);
    expect((await loaded(-6)).map((line) => line.key)).toEqual(["other"]);
  });

  test("a page that saves a room leaves another tab's lines of it alone", async () => {
    await opened();
    await saved(-7, [[{ key: "mine", state: "sending", messageId: null }]]);
    await page.evaluate(async () => {
      await window.kept.outboxStore(window.kept.rethrown).save(-7, []);
    });

    expect((await loaded(-7)).map((line) => line.key)).toEqual(["mine"]);
  });

  test("come back as the room screen holds them, mentions, replies and files with them", async () => {
    await opened();

    const held = await page.evaluate(async () => {
      const { ref, outboxStore, outboxOf, withSent, withWaiting, rethrown } = window.kept;
      const store = outboxStore(rethrown);
      const list = ref<ReturnType<typeof outboxOf>>([]);
      const reply = { messageId: "40", scope: "message" as const, senderName: "person-a", text: "quoted" };
      const file = { key: "picked", file: new File(["file body"], "c.png", { type: "image/png" }), previewUrl: null };
      const save = async (items: typeof list.value) => {
        list.value = items;
        await store.save(-10, list.value);
      };

      await save([...list.value, ...outboxOf("hello agent-a", [], 100, reply, [{ offset: 6, length: 7, person: 1 }])]);
      await save([...list.value, ...outboxOf("caption", [file], 101, reply)]);
      await save(withWaiting(list.value, [list.value[0]!.key]));
      await save(withSent(list.value, list.value[1]!.key, "41"));

      return list.value.map(({ file: _file, ...line }) => JSON.parse(JSON.stringify(line)) as typeof line);
    });

    await page.reload();
    await page.waitForFunction(() => "kept" in window);

    const back = await page.evaluate(async () => {
      const items = await window.kept.outboxStore(window.kept.rethrown).load(-10);

      return Promise.all(items.map(async ({ file, ...line }) => ({ line, body: file === null ? null : await file.file.text() })));
    });

    expect(held.map((line) => line.state)).toEqual(["waiting", "sending"]);
    expect(back).toEqual([
      { line: held[0]!, body: null },
      { line: held[1]!, body: "file body" }
    ]);
  });

  test("that cannot be written are reported, nothing of them left behind, and are written by the next save", async () => {
    await opened();

    const told = await page.evaluate(async () => {
      const { outboxStore, outboxOf, rethrown } = window.kept;
      const failures: string[] = [];
      const store = outboxStore((doing, error) => failures.push(`${doing} ${String(error)}`));
      const items = outboxOf("", [{ key: "picked", file: new File(["body"], "d.png", { type: "image/png" }), previewUrl: null }], 100);
      const put = IDBObjectStore.prototype.put;
      const fileKept = async (): Promise<boolean> => {
        const database = await new Promise<IDBDatabase>((resolve) => {
          const request = indexedDB.open("bmo-outbox");

          request.onsuccess = () => resolve(request.result);
        });

        return await new Promise<boolean>((resolve) => {
          const request = database.transaction("files").objectStore("files").count(items[0]!.key);

          request.onsuccess = () => resolve(request.result > 0);
        });
      };

      IDBObjectStore.prototype.put = function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
        if (this.name === "lines") throw new Error("no room left");

        return put.call(this, value, key);
      };

      try {
        await store.save(-11, items);
      } finally {
        IDBObjectStore.prototype.put = put;
      }

      const left = await fileKept();

      await store.save(-11, items);

      return { failures, left, after: await fileKept(), back: (await outboxStore(rethrown, () => null).load(-11)).length };
    });

    expect(told).toEqual({ failures: ["save Error: no room left"], left: false, after: true, back: 1 });
  });

  // docs/web.md, 「A room given another number」.
  test("go to the room's new number beside its own, the messages they name renumbered, and twice is once", async () => {
    await opened();
    await saved(-8, [[{ key: "sent", state: "sending", messageId: "41" }, { key: "file", state: "waiting", messageId: null, withFile: true }]]);
    await saved(-9, [[{ key: "there", state: "failed", messageId: null }]]);

    const moved = async (fails: boolean): Promise<string> =>
      await page.evaluate(async (fails) => {
        return await window.kept
          .outboxStore(window.kept.rethrown)
          .move(-8, -9, async (id) => {
            if (fails) throw new Error("not answered");

            return `${id}7`;
          })
          .then(() => "moved", () => "failed");
      }, fails);

    expect(await moved(true)).toBe("failed");
    expect((await loaded(-8)).map((line) => line.key)).toEqual(["sent", "file"]);

    for (let twice = 0; twice < 2; twice += 1) {
      expect(await moved(false)).toBe("moved");
      expect(await loaded(-8)).toEqual([]);

      const there = await loaded(-9);

      expect(there.map((line) => line.key).toSorted()).toEqual(["file", "sent", "there"]);
      expect(there.find((line) => line.key === "sent")?.messageId).toBe("417");
      expect(there.find((line) => line.key === "file")?.file?.name).toBe("file.png");
    }
  });
});
