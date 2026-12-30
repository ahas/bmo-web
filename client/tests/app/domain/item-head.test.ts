import { describe, expect, test } from "bun:test";

import { formatDayClock, spanClock } from "bmo-ui/app/domain/time";

import { headFigures, headStrip } from "../../../apps/web/app/domain/item-head";
import { waitingMoment } from "../../../apps/web/app/domain/todos";
import { waitingWords } from "../../../apps/web/shared/queue-standing";
import { wording } from "../../../apps/web/shared/wording";
import { placeOf } from "../../support/item-place";

import type { HeadFiguresInput, HeadStrip } from "../../../apps/web/app/domain/item-head";
import type { ItemFigures, ItemPlace, JobLine, JobWait, JobWaitItem, TodoItem } from "../../../apps/web/shared/types";

// The upper part of an item's window (docs/web.md, the TODO modal): the one line on what the item waits for or is stuck
// on, and the figures of its runs.

Object.assign(globalThis, { useAppConfig: () => ({ bmoUi: { zone: "Asia/Seoul", locale: "ko-KR", dateLocale: "ko" } }) });

const t = wording;
const NOW = 1_756_900_000;
const SINCE = (NOW - 120) * 1000;
const FULL = "cd /srv/work && bun test tests/a.test.ts 2>&1 | tail -30";
const SHORT = "bun test tests/a.test.ts";

const thing = (over: Partial<JobWaitItem> = {}): JobWaitItem => ({
  id: "run-a",
  kind: "shell",
  description: null,
  command: FULL,
  since: SINCE,
  lastWroteAt: null,
  passed: null,
  failed: null,
  ...over
});

const wait = (over: Partial<JobWait> = {}): JobWait => ({
  for: "background-work",
  since: SINCE,
  resting: null,
  seat: null,
  checkout: null,
  service: null,
  question: null,
  parked: null,
  check: null,
  orderer: null,
  owes: null,
  reason: null,
  said: null,
  waits: [thing()],
  ...over
});

function item(place: Partial<ItemPlace> = {}, over: Partial<TodoItem> = {}): TodoItem {
  return { id: 5, done: false, doneAt: null, attempts: 1, seconds: null, place: placeOf(5, "working", place), ...over } as TodoItem;
}

function strip(of: TodoItem): HeadStrip | null {
  const words = waitingWords(t, of.place.wait, of.waitingOn ?? [], waitingMoment, (state) => state);

  return headStrip(t, of, words, NOW);
}

const looping = { command: FULL, runs: 4, failed: 2, since: (NOW - 2_280) * 1000, changedAt: (NOW - 3_000) * 1000 };
const stalled = { since: (NOW - 600) * 1000 };
const sinceSaid = (at: number) => t("todo.label.job_wait_since", { time: waitingMoment(at) });
const minutes = (m: number) => t("common.label.minutes", { m });
const occurrences = (where: unknown, what: string) => JSON.stringify(where).split(what).length - 1;

describe("the line on what an item waits for or is stuck on", () => {
  test("is absent where there is nothing to say", () => {
    expect(strip(item())).toBeNull();
  });

  test("says a close held by the merge order on its own line, not the send the review owes", () => {
    const held = wait({ for: "review", owes: "close", waits: [] });
    const shown = strip(item({ jobWaiting: held, wait: { named: "#7", reason: null, parts: [{ kind: "item-merge", item: 7, raw: "#7", come: false }] } }))!;

    expect(shown.lead).toBe(t("todo.label.job_wait_merge"));
    expect(JSON.stringify(shown)).not.toContain(t("todo.label.job_wait_review_close"));
  });

  test("names a lone command short and unfolds it whole, its time said once by the line", () => {
    const shown = strip(item({ jobWaiting: wait() }))!;

    expect(shown).toMatchObject({ tone: "quiet", text: SHORT, code: true, restated: false, count: null, elapsed: minutes(2), since: sinceSaid(SINCE) });
    expect(shown.entries).toEqual([{ key: "run-a", label: null, text: null, command: FULL, link: null, item: null, detail: "" }]);
  });

  test("names a described command by its words and keeps the command for the unfolded list", () => {
    const shown = strip(item({ jobWaiting: wait({ waits: [thing({ description: "the album tests" })] }) }))!;

    expect(shown).toMatchObject({ text: "the album tests", code: false, restated: true });
    expect(shown.entries.map((one) => [one.text, one.command])).toEqual([["the album tests", FULL]]);
  });

  test("has nothing to unfold where the line says all there is", () => {
    expect(strip(item({ jobWaiting: wait({ for: "answer", waits: [] }) }))!.entries).toEqual([]);
    expect(strip(item({ jobWaiting: wait({ waits: [thing({ kind: "subagent", command: null, description: "read notes" })] }) }))!.entries).toEqual([]);
  });

  test("keeps the words of a thing the line does not name, and takes the thing's start where the wait has none", () => {
    const shown = strip(
      item({ jobWaiting: wait({ for: "checkout", checkout: "repo-a", since: null, waits: [thing({ description: "the holder", command: null })] }) })
    )!;

    expect(shown).toMatchObject({ text: "repo-a", elapsed: minutes(2) });
    expect(shown.entries.map((one) => one.text)).toEqual(["the holder"]);
  });

  test("counts several things and unfolds each of them", () => {
    const shown = strip(item({ jobWaiting: wait({ waits: [thing(), thing({ id: "run-b", command: "bun run build" })] }) }))!;

    expect(shown.count).toBe(t("todo.label.job_wait_parts", { n: 2 }));
    expect(shown.entries.map((one) => one.command)).toEqual([FULL, "bun run build"]);
    expect(shown.entries[1]!.detail).toBe(`${sinceSaid(SINCE)} · ${minutes(2)}`);
  });

  test("gives the line to a repeated failure over a stall, a wait and a condition, each still listed", () => {
    const shown = strip(
      item({
        jobLooping: looping,
        jobStalled: stalled,
        jobWaiting: wait({ for: "answer", waits: [] }),
        wait: { named: "x", reason: "a note", parts: [] }
      })
    )!;

    expect(shown).toMatchObject({ tone: "warning", lead: t("todo.label.job_looping", { runs: 4 }), text: SHORT, elapsed: minutes(38) });
    expect(shown.entries.map((one) => one.label)).toEqual([
      null,
      t("todo.label.job_stalled"),
      t("todo.label.job_wait_answer"),
      t("todo.label.wait_condition"),
      t("todo.label.wait_note")
    ]);
    expect(shown.entries[1]!.detail).toBe(`${sinceSaid(stalled.since)} · ${minutes(10)}`);
    expect(shown.entries[2]!.detail).toBe(`${sinceSaid(SINCE)} · ${minutes(2)}`);
  });

  test("lists a command both waited for and failing once, the wait's figures under it", () => {
    const shown = strip(
      item({ jobLooping: looping, jobWaiting: wait({ waits: [thing({ command: SHORT, passed: 7, failed: 1 })] }) })
    )!;

    expect(shown.entries).toHaveLength(1);
    expect(occurrences(shown.entries, "tests/a.test.ts")).toBe(1);
    expect(shown.entries[0]!.command).toBe(FULL);
    expect(shown.entries[0]!.detail).toContain(t("todo.label.job_wait_progress", { passed: 7, failed: 1 }));
    expect(shown.entries[0]!.detail).toContain(sinceSaid(SINCE));
  });

  test("hands the wait's head on where its first thing joins the failure", () => {
    const shown = strip(
      item({ jobLooping: looping, jobStalled: stalled, jobWaiting: wait({ waits: [thing(), thing({ id: "run-b", command: "bun run build" })] }) })
    )!;

    expect(shown.entries.map((one) => one.label)).toEqual([
      t("todo.label.job_wait_background"),
      t("todo.label.job_stalled"),
      t("todo.label.job_wait_background")
    ]);
  });

  test("keeps the count of the things waiting behind a warning", () => {
    const shown = strip(item({ jobStalled: stalled, jobWaiting: wait({ waits: [thing(), thing({ id: "run-b" })] }) }))!;

    expect(shown).toMatchObject({ tone: "warning", count: t("todo.label.job_wait_parts", { n: 2 }) });
    expect(shown.entries).toHaveLength(2);
  });

  test("stands the first condition with the note, and unfolds every condition and the whole note", () => {
    const of = item(
      { wait: { named: "x", reason: "after the release", parts: [{ kind: "item-end", item: 7, raw: "a", come: false }, { kind: "seat", seat: "coder", raw: "b", come: false }] } },
      { waitingOn: [{ item: 7, title: "the first", state: "working" }] }
    );
    const shown = strip(of)!;

    expect(shown).toMatchObject({ lead: t("todo.label.wait_condition"), item: 7, restated: true, count: t("todo.label.job_wait_parts", { n: 2 }) });
    expect(shown.link).toBe(t("todo.label.wait_ref_state", { id: 7, title: "the first", state: "working" }));
    expect(shown.text).toContain("after the release");
    expect(shown.entries.map((one) => one.item)).toEqual([7, null, null]);
  });

  test("counts no closing line of a met condition as a condition", () => {
    const shown = strip(item({ wait: { named: "x", reason: null, parts: [{ kind: "seat", seat: "coder", raw: "b", come: true }] } }))!;

    expect(shown.count).toBeNull();
    expect(shown.entries).toHaveLength(2);
  });

  test("leaves a lone condition with no note on the line, and a note alone unfoldable", () => {
    expect(strip(item({ wait: { named: "x", reason: null, parts: [{ kind: "seat", seat: "coder", raw: "b", come: false }] } }))!.entries).toEqual([]);

    const note = strip(item({ wait: { named: null, reason: "after the release" } }))!;

    expect(note).toMatchObject({ lead: t("todo.label.wait_note"), text: "after the release", restated: true });
    expect(note.entries.map((one) => one.text)).toEqual(["after the release"]);
  });
});

const job = (over: Partial<JobLine> = {}): JobLine => ({
  job: 1,
  run: "run-1",
  agent: "agent-a",
  todoId: 5,
  title: null,
  purpose: null,
  startedAt: NOW - 25_731,
  finishedAt: null,
  tools: 929,
  models: [],
  spent: { inputTokens: 1_000, outputTokens: 2_000, cacheReadTokens: 0, cacheWriteTokens: 0 },
  ...over
});

const figures = (seconds: number, waited: number): ItemFigures =>
  ({ stages: [], total: { seconds, tools: null, spent: null }, waited, unstaged: null, running: null, readAt: NOW }) as ItemFigures;

function read(over: Partial<HeadFiguresInput>) {
  return headFigures(t, { item: item(), lastJob: job(), lastJobTimes: null, figures: figures(25_800, 222), now: NOW, ...over });
}

const rowsOf = (shown: ReturnType<typeof read>) => Object.fromEntries(shown.rows.map((one) => [one.key, one.value]));

describe("the figures of the window's upper part", () => {
  test("stands a running job's clock, and its start, work, wait, tools and tokens", () => {
    const shown = read({});

    expect(shown.time).toEqual({ text: "7:08:51", value: 25_731 });
    expect(shown.done).toBeNull();
    expect(shown.rows.map((one) => one.key)).toEqual(["started", "worked", "agent_wait", "tools", "tokens"]);
    expect(shown.rows[1]).toMatchObject({ value: spanClock(t, 25_800), aside: t("todo.label.head_run_number", { n: 1 }) });
    expect(shown.rows[3]).toMatchObject({ value: t("room.label.runs_count", { n: "929" }), number: 929 });
    expect(shown.rows[4]!.number).toBe(3_000);
  });

  test("says no time and no end stamp twice for an item done in one run", () => {
    const finishedAt = NOW - 60;
    const shown = read({
      item: item({ state: "done" }, { done: true, doneAt: finishedAt, seconds: 15_960 }),
      lastJob: job({ startedAt: finishedAt - 15_960, finishedAt }),
      figures: figures(15_960, 0)
    });

    expect(shown.time).toEqual({ text: spanClock(t, 15_960), value: null });
    expect(shown.done).toBe(formatDayClock(finishedAt));
    expect(shown.rows.map((one) => one.key)).toEqual(["started", "worked", "tools", "tokens"]);
    expect(rowsOf(shown).worked).toBe(t("room.label.runs_count", { n: 1 }));
  });

  test("adds the total and the last run for an item run more than once", () => {
    const shown = read({
      item: item({ state: "done" }, { done: true, doneAt: NOW, attempts: 3, seconds: 9_000 }),
      lastJob: job({ startedAt: NOW - 4_000, finishedAt: NOW }),
      lastJobTimes: { worked: 3_000, waited: 120 },
      figures: figures(8_000, 500)
    });

    expect(rowsOf(shown)).toMatchObject({ worked: spanClock(t, 8_000), agent_wait: spanClock(t, 500) });
    // The total already stands beside the state.
    expect(rowsOf(shown).total).toBeUndefined();
    expect(rowsOf(shown).last_run).toBe(
      [spanClock(t, 4_000), t("todo.label.step_time", { time: spanClock(t, 3_000) }), t("todo.label.step_waited", { time: spanClock(t, 120) })].join(" · ")
    );
  });

  test("says a wait only the last run had once", () => {
    const shown = read({
      item: item({ state: "held" }, { attempts: 2, seconds: 600 }),
      lastJob: job({ startedAt: NOW - 100, finishedAt: NOW }),
      lastJobTimes: { worked: 80, waited: 30 },
      figures: figures(600, 30)
    });

    expect(rowsOf(shown).agent_wait).toBe(spanClock(t, 30));
    expect(rowsOf(shown).last_run).not.toContain(t("todo.label.step_waited", { time: spanClock(t, 30) }));
  });

  test("says an ended item's time before its runs are read", () => {
    const shown = read({ item: item({ state: "done" }, { done: true, doneAt: NOW, seconds: 600 }), lastJob: undefined });

    expect(shown.time).toEqual({ text: spanClock(t, 600), value: null });
  });

  test("says no job has run only where none did", () => {
    const none = read({ item: item({ state: "held" }, { attempts: 0 }), lastJob: null, figures: null });

    expect(none.time).toBeNull();
    expect(none.rows).toEqual([expect.objectContaining({ key: "worked", value: t("todo.status.no_job_yet") })]);

    const earlier = read({ item: item({ state: "held" }, { attempts: 2, seconds: 600 }), lastJob: null, figures: null });

    expect(rowsOf(earlier)).toEqual({ worked: t("room.label.runs_count", { n: 2 }) });
  });

  test("holds every value open while the runs are unread", () => {
    const shown = read({ lastJob: undefined, figures: undefined });

    expect(shown.time).toEqual({ text: null, value: null });
    expect(shown.rows.map((one) => one.value)).toEqual(shown.rows.map(() => null));
    expect(shown.rows.length).toBeGreaterThan(0);
  });
});
