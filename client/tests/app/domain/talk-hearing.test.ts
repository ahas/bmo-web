import { beforeEach, describe, expect, test } from "bun:test";

import { AS_SENT, keptHearing, personOf } from "../../../apps/web/app/domain/talk-hearing";
import { globalsRestoredAfter } from "../../support/globals";

import type { GroupSeat } from "../../../apps/web/shared/live-talk";

// What a reader chose to hear of each person, kept in this browser (docs/web.md, 「The talk of several」).

const stored = new Map<string, string>();

globalsRestoredAfter(["window"]);

beforeEach(() => {
  stored.clear();
  Object.assign(globalThis, { window: { localStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value) } } });
});

const seat = (part: Partial<GroupSeat>): GroupSeat => ({ seat: 1, name: "tester", muted: false, mine: false, ...part });

describe("the kept hearing", () => {
  test("tells apart people of one name, and knows each again on another seat", () => {
    const people = [
      seat({ account: 1 }),
      seat({ guest: true }),
      seat({ agentName: "tester" }),
      seat({ supervisor: true }),
      seat({ server: "there" }),
      seat({ server: "there", agentName: "tester" }),
      seat({ server: "elsewhere" })
    ];

    expect(new Set(people.map(personOf)).size).toBe(people.length);
    expect(personOf(seat({ account: 1, seat: 9, muted: true }))).toBe(personOf(people[0]!));
  });

  test("is each account's own, forgets a person heard as sent again, and keeps what another tab kept", () => {
    let account: number | null = 1;
    const kept = keptHearing(() => account);
    const other = keptHearing(() => account);

    kept.keep("first", { volume: 50, muted: false });
    other.keep("second", { volume: 100, muted: true });
    expect([kept.read("first").volume, kept.read("second").muted]).toEqual([50, true]);

    account = null;
    expect(kept.read("first")).toEqual(AS_SENT);

    account = 1;
    kept.keep("first", AS_SENT);
    kept.keep("second", AS_SENT);
    expect([...stored.values()]).toEqual(["{}"]);
  });

  test("reads a broken value as nothing kept", () => {
    const kept = keptHearing(() => null);

    for (const value of ["{", "null", '{"first":{"volume":900,"muted":false},"second":{"volume":"50"}}']) {
      stored.set("bmo-web.talk-hearing", value);
      expect([kept.read("first"), kept.read("second")]).toEqual([AS_SENT, AS_SENT]);
    }
  });
});
