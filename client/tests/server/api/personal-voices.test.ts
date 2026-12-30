import { beforeEach, describe, expect, test } from "bun:test";

import { globalsRestoredAfter } from "../../support/globals";
import { asked, routeOf } from "../../support/nitro";
import { answer, standIn, standInSlot } from "../../support/units";

// The routes of a person's own voices and personas and of a supervisor's choices (docs/web.md, 「Settings」): each is
// asked for the signed-in login's own account and no other.

const MEMBER = 2;
const VOICE = "o-0123456789abcdef";

standIn("WEB_SERVER", (one) => (one.path === "/relations/check" ? answer({ allowed: false }) : answer({ sections: ["supervisors"] })));

const voice = standInSlot(
  "receiver/speech",
  (one) => (one.path.startsWith("/voices?") ? answer({ items: [], more: false, languages: ["de", "ko"] }) : new Response("sound", { headers: { "content-type": "audio/ogg" } })),
  { headers: true }
);

const agency = standIn(
  "AGENCY",
  (one) => {
    if (one.path.split("?")[0] === "/supervisors") {
      return answer({ items: [{ name: "mine", ownerAccount: MEMBER }, { name: "theirs", ownerAccount: 3 }], more: false });
    }

    return answer({ speech, voices: [], personas: [], removed: true });
  },
  { headers: true }
);

let speech = "unfilled";

const globals: Record<string, unknown> = globalThis;

globalsRestoredAfter(["requireUserSession"]);
globals.requireUserSession = async () => ({ user: { name: "member", id: MEMBER }, sid: "bmo.sid=voices" });

const list = await routeOf(import("../../../apps/web/server/api/account/personal-voices.get"));
const save = await routeOf(import("../../../apps/web/server/api/account/personal-voices/[name].put"));
const remove = await routeOf(import("../../../apps/web/server/api/account/personal-voices/[name].delete"));
const personas = await routeOf(import("../../../apps/web/server/api/account/personal-personas.get"));
const sample = await routeOf(import("../../../apps/web/server/api/account/personal-voices/[name]/sample.get"));
const choose = await routeOf(import("../../../apps/web/server/api/supervisors/[name]/choices.put"));

const body = { address: "https://github.com/owner-a/repo-a/blob/main/reference.wav", adapter: " ", title: "Voice A", speaks: "en", referenceWords: "Words.", source: "Recorded.", license: "CC0", extra: 1 };
const calls = () => agency.asked.filter((one) => !one.path.startsWith("/supervisors?") && one.path !== "/supervisors").map((one) => [one.method, one.path]);

beforeEach(() => {
  agency.asked.length = 0;
  voice.asked.length = 0;
});

describe("a person's own voices and personas", () => {
  test("are listed, saved, removed and read under the signed-in account alone", async () => {
    await asked(list, {});
    await asked(save, { params: { name: "narrator" }, body });
    await asked(remove, { params: { name: "narrator" } });
    await asked(personas, {});

    expect(calls()).toEqual([
      ["GET", `/personal-voices/${MEMBER}`],
      ["PUT", `/personal-voices/${MEMBER}/narrator`],
      ["DELETE", `/personal-voices/${MEMBER}/narrator`],
      ["GET", `/personal-personas/${MEMBER}`]
    ]);
    // The agency refuses a field it does not know, so the empty adapter and the stray one stay behind.
    const { adapter: _adapter, extra: _extra, ...kept } = body;

    expect(agency.asked[1]!.body).toEqual(kept);
  });

  test("name the languages the voice engine reads, asked only where it answers", async () => {
    speech = "answering";
    expect(await (await asked(list, {})).answer).toMatchObject({ languages: ["de", "ko"] });

    speech = "unanswered";
    expect(await (await asked(list, {})).answer).toMatchObject({ languages: [] });
    expect(voice.asked.map((one) => one.path)).toEqual(["/voices?limit=1"]);
    speech = "unfilled";
  });

  test("refuse a name that would climb out of the account's path", async () => {
    expect((await asked(remove, { params: { name: "../3/narrator" } })).status).toBe(400);
    expect(calls()).toEqual([]);
  });

  test("are sampled with the signed-in account named to the voice engine", async () => {
    await asked(sample, { params: { name: VOICE } });

    expect(voice.asked.map((one) => [one.path, one.headers?.["owner-key"]])).toEqual([[`/voices/${VOICE}/sample`, String(MEMBER)]]);
    expect((await asked(sample, { params: { name: "narrator" } })).status).toBe(404);
    expect(voice.asked.length).toBe(1);
  });
});

describe("a supervisor's choices", () => {
  test("keep a kind left out apart from the null that returns it", async () => {
    await asked(choose, { params: { name: "mine" }, body: { voice: null } });
    await asked(choose, { params: { name: "mine" }, body: { persona: "plugin-a", other: 1 } });

    expect(agency.asked.filter((one) => one.method === "PUT").map((one) => [one.path, one.body, one.headers?.["owner-key"]])).toEqual([
      ["/supervisors/mine/choices", { voice: null }, String(MEMBER)],
      ["/supervisors/mine/choices", { persona: "plugin-a" }, String(MEMBER)]
    ]);
  });

  test("of another person's supervisor are not written", async () => {
    expect((await asked(choose, { params: { name: "theirs" }, body: { voice: null } })).status).toBe(404);
    expect(calls()).toEqual([]);
  });
});
