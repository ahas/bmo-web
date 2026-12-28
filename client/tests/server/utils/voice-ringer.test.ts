import { beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";

import { scratchWebDatabase } from "../../support/web-database";

// Which devices a finished voice briefing rings (docs/web.md, 「Notifications」): those that asked for voice notices,
// of accounts that read its room, with the kind alone.

await scratchWebDatabase();

const { useWebSql } = await import("../../../apps/web/server/utils/db");
const { VoiceRinger } = await import("../../../apps/web/server/utils/voice-ringer");

// The library `push.ts` sends through, resolved as the console resolves it.
const { default: webpush } = (await import(Bun.resolveSync("web-push", join(import.meta.dir, "../../../apps/web")))) as {
  default: {
    generateVAPIDKeys: () => { publicKey: string; privateKey: string };
    sendNotification: (subscription: { endpoint: string }, body: string, options?: Record<string, unknown>) => Promise<unknown>;
  };
};

(globalThis as Record<string, unknown>).useWebSql = useWebSql;

const keys = webpush.generateVAPIDKeys();
const sent: { endpoint: string; body: string; options?: Record<string, unknown> }[] = [];

webpush.sendNotification = async ({ endpoint }, body, options) => void sent.push({ endpoint, body, options });
process.env.BMO_VAPID_PUBLIC_KEY = keys.publicKey;
process.env.BMO_VAPID_PRIVATE_KEY = keys.privateKey;

for (const [endpoint, user, voice] of [["https://push/app", "reader", true], ["https://push/browser", "reader", false], ["https://push/talker", "talker", true], ["https://push/stranger", "stranger", true]] as const) {
  await useWebSql().run("INSERT INTO web_push_devices (endpoint, user_name, p256dh, auth, kinds, refused, voice, created_at) VALUES ($1, $2, 'k', 'a', '', '', $3, 1)", endpoint, user, voice);
}

const accounts: Record<string, number> = { reader: 2, talker: 3, stranger: 4 };
const ringer = new VoiceRinger({
  account: async (login) => ({ name: login, id: accounts[login]!, administrator: false }),
  hears: async (login, room) => login !== "stranger" && room === -32,
  failed: (error) => {
    throw error;
  }
});

const briefing = { id: 1, chatId: -32, messageId: null, kind: "summary", state: "done", plays: true, synthesisId: 9, talkAccount: null };
const ended = (id: number, over: Record<string, unknown> = {}) => ({ name: "briefing.ended", data: JSON.stringify({ id, data: { ...briefing, ...over } }) });
const rung = () => sent.map((one) => one.endpoint).sort();

beforeEach(() => {
  sent.length = 0;
});

describe("a finished briefing", () => {
  test("rings the devices that asked, of accounts reading its room, with the kind alone", async () => {
    await ringer.heard([ended(1)]);

    expect(rung()).toEqual(["https://push/app", "https://push/talker"]);
    expect(sent[0]!.body).toBe('{"kind":"voice"}');
    expect(sent[0]!.options).toMatchObject({ TTL: 86_400, urgency: "high", topic: "voice" });
  });

  test("leaves out the account whose live talk it was said in", async () => {
    await ringer.heard([ended(2, { talkAccount: 3 })]);

    expect(rung()).toEqual(["https://push/app"]);
  });

  test("rings nothing where no listener plays it by itself", async () => {
    await ringer.heard([
      ended(3, { kind: "full" }),
      ended(4, { state: "failed" }),
      ended(5, { state: "stopped" }),
      ended(6, { plays: false }),
      ended(7, { synthesisId: null }),
      ended(8, { chatId: -200 })
    ]);

    expect(sent).toEqual([]);
  });

  test("is where the engine is asked from again, until it no longer keeps it", async () => {
    await ringer.heard([ended(41, { kind: "full" })]);
    expect(ringer.path()).toBe("/events?kinds=briefing.ended&after=41");

    ringer.gone();
    expect(ringer.path()).toBe("/events?kinds=briefing.ended");
  });
});
