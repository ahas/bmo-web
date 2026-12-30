import { describe, expect, test } from "bun:test";

import { asksFirst, deskOf, mergedSaid, TalkDesk } from "../../../apps/web/app/domain/talk-desk";

import type { TalkEngine, TalkReport, TalkStart, TalkView } from "../../../apps/web/app/domain/talk-desk";

// The one place a live talk is held, its engine standing in.

const talk = (chatId: number): TalkStart<"solo"> => ({ kind: "solo", chatId, returnTo: `/rooms/${chatId}`, name: `room-${chatId}`, since: null, waits: undefined });

function engine() {
  const calls: string[] = [];
  const reports: TalkReport<"solo">[] = [];
  const solo: TalkEngine<"solo"> = {
    start: (asked, report) => {
      calls.push(`start ${asked.chatId}`);
      reports.push(report);
    },
    end: (chosen) => calls.push(chosen ? "leave" : "end"),
    acts: { toggleSpeaker: () => calls.push("speaker") }
  };

  return { solo, calls, reports };
}

function desk() {
  const stand = engine();
  const held = new TalkDesk();
  const disconnect = held.connect("solo", stand.solo);
  let seen: TalkView = { talk: null, attached: false };

  held.subscribe((view) => (seen = view));

  return { ...stand, held, disconnect, seen: () => seen };
}

describe("the talk desk", () => {
  test("keeps the talk as its screen goes, shrunk once the last one has", () => {
    const { held, calls, seen } = desk();

    held.start(talk(1));

    const first = held.attach();
    const second = held.attach();

    first();
    first();
    expect(seen()).toMatchObject({ attached: true, talk: { full: true } });

    second();
    expect(seen()).toMatchObject({ attached: false, talk: { chatId: 1, full: false } });
    expect(calls).toEqual(["start 1"]);

    // The way back enlarges before the screen stands again.
    held.setFull(true);
    expect(seen().talk?.full).toBe(true);
  });

  test("ends the standing talk as a second starts, within the same call, and hears no more of it", () => {
    const { held, calls, reports, seen } = desk();

    held.start(talk(1));
    held.start(talk(2));

    // Another room is left by choice; the same one may take its seat up again.
    expect(calls).toEqual(["start 1", "leave", "start 2"]);
    held.start(talk(2));
    expect(calls.slice(3)).toEqual(["end", "start 2"]);

    reports[0]!.placed({ name: "stale" });
    reports[0]!.linked({ linkId: 1, url: "https://console.test/talk/stale" });
    reports[0]!.over();
    expect(seen().talk).toMatchObject({ chatId: 2, name: "room-2", link: null });

    reports[2]!.over();
    expect(seen().talk).toBeNull();
    expect(calls).toHaveLength(5);
  });

  test("keeps the standing talk where no engine carries the one asked for", () => {
    const { held, seen } = desk();

    held.start(talk(1));

    expect(() => held.start({ kind: "group", chatId: 2, returnTo: "/rooms/2", name: "room-2", since: null, seating: { how: "running", talkId: 7 } })).toThrow();
    expect(seen().talk?.chatId).toBe(1);
  });

  test("ends the talk as its engine is taken away", () => {
    const { held, disconnect, calls, seen } = desk();

    held.start(talk(1));
    disconnect();

    expect(seen().talk).toBeNull();
    expect(calls).toEqual(["start 1", "end"]);
  });

  test("keeps what a link's talk was asked by as its seat names a room", () => {
    const held = new TalkDesk();
    const reports: TalkReport<"group">[] = [];
    let seen: TalkView = { talk: null, attached: false };

    held.connect("group", { start: (_asked, report) => reports.push(report), end: () => {}, acts: { change: () => {}, hear: () => {}, deafen: () => {}, reopen: () => {}, invite: () => {}, unlink: () => {}, lineKept: () => {} } });
    held.subscribe((view) => (seen = view));
    held.start({ kind: "group", chatId: null, returnTo: "/talk/abc", name: "talk", since: null, seating: { how: "link", token: "abc", name: "tester" } });
    reports[0]!.placed({ chatId: 3, returnTo: "/rooms/3" });

    expect(seen.talk).toMatchObject({ chatId: 3, returnTo: "/rooms/3", seating: { how: "link", token: "abc" } });
    expect(held.acts("group")).not.toBeNull();
    expect(held.acts("solo")).toBeNull();
  });

  test("asks before a talk is started over one at the desk or on another page", () => {
    const { held, seen } = desk();

    expect([asksFirst(seen().talk, false), asksFirst(seen().talk, true)]).toEqual([false, true]);

    held.start(talk(1));
    expect([asksFirst(seen().talk, false), held.talking]).toEqual([true, true]);
  });

  test("reads a message anew over what was held of it", () => {
    const said = (messageId: string, text: string) => ({ messageId: messageId as never, text });

    expect(mergedSaid([said("1", "one"), said("2", "two")], [said("2", "two, edited"), said("3", "three")]).map((one) => one.text)).toEqual(["one", "two, edited", "three"]);
  });

  test("shows two subscribers the same talk, until one lets go", () => {
    const { held, seen } = desk();
    let other: TalkView | null = null;
    const unsubscribe = held.subscribe((view) => (other = view));

    held.start(talk(1));
    expect(other!).toEqual(seen());

    unsubscribe();
    held.end(true);
    expect(other!.talk?.chatId).toBe(1);
  });

  test("is the top window's where that window has one of this origin", () => {
    const top = { bmoTalkDesk: new TalkDesk() };
    const foreign = {
      get bmoTalkDesk(): TalkDesk {
        throw Object.assign(new Error("cross-origin"), { name: "SecurityError" });
      }
    };

    const own = new TalkDesk();

    expect(deskOf({ top })).toBe(top.bmoTalkDesk);
    expect(deskOf({ top, bmoTalkDesk: own })).toBe(own);
    expect(deskOf({ top: foreign })).toBeInstanceOf(TalkDesk);
  });
});
