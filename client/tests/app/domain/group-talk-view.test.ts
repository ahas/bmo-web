import { expect, test } from "bun:test";

import { SoundedLine } from "../../../apps/web/app/domain/group-talk-line";
import { awaitsTurn, talkSubtitles } from "../../../apps/web/app/domain/group-talk-view";

import type { RoomTalkLine } from "../../../apps/web/app/domain/group-talk-view";

const line = (messageId: string, waiting = false): RoomTalkLine => ({ key: messageId, messageId, name: "tester", words: `words ${messageId}`, waiting });

function sounded(on: boolean, whole = false): SoundedLine {
  const one = new SoundedLine(2, () => 0);

  one.told({ type: "line-sound", seat: 2, messageId: "1", on, atMs: 1_000, ofMs: 1_000, whole });

  return one;
}

test("a talk's subtitles keep the sounding line and the latest others, and leave out a line waiting for its turn", () => {
  const words = new Map([[1, { text: "being said", kept: false, ended: false }]]);
  const talk = { talkId: 5, seats: [{ seat: 1, name: "tester", muted: false, mine: true }] };
  const spoken = new Map([
    ["1", sounded(true)],
    ["5", sounded(false, true)]
  ]);
  const lines = [line("1"), line("2"), line("3"), line("4", true), line("5", true)];
  const shown = talkSubtitles(lines, { talk, words, spoken }, 4);

  expect(shown.map((one) => one.key)).toEqual(["1", "3", "5", "saying:1"]);
  expect(shown[0]!.sound!.place().state).toBe("saying");
  expect(talkSubtitles(lines, { talk, words, spoken }, 1).map((one) => one.key)).toEqual(["1", "saying:1"]);
});

test("a voiced line of a supervisor's waits until it is said, a written one never does", () => {
  const row: Parameters<typeof awaitsTurn>[0] = { look: { role: "assistant" }, text: "[Voice] to be said" };

  expect([awaitsTurn(row), awaitsTurn({ ...row, said: true }), awaitsTurn({ ...row, text: "written" })]).toEqual([true, false, false]);
});
