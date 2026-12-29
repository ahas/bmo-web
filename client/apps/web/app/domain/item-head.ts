import { formatDayClock, spanClock } from "bmo-ui/app/domain/time";

import { writtenTokens } from "./job-line";
import { countText } from "./numbers";
import { shortCommand } from "./short-command";
import { uptimeClock } from "./status";
import { jobWaitDetail, stoodFor, waitingMoment } from "./todos";
import { tokenText } from "./usage";
import { jobGoingOn } from "#shared/item-place";
import { jobWaitWords } from "#shared/job-wait";

import type { waitingWords } from "#shared/queue-standing";
import type { ItemFigures, ItemJob, JobLine, TodoItem } from "#shared/types";
import type { Translate } from "#shared/wording";

// What the upper part of an item's window says: the one line on what the item waits for or is stuck on, and the
// figures of its runs (docs/web.md, the TODO modal).

/** One thing of the unfolded list: a name where the line above does not say it, words, a command line, the item its
 * pressed words open and the figures beside them. */
export interface HeadEntry {
  key: string;
  label: string | null;
  text: string | null;
  command: string | null;
  link: string | null;
  item: number | null;
  detail: string;
}

export interface HeadStrip {
  tone: "quiet" | "warning";
  icon: string;
  lead: string;
  // The pressed words of the item the line names, ahead of its text.
  link: string | null;
  item: number | null;
  text: string;
  // Whether the text is a command line.
  code: boolean;
  // Whether the unfolded list says the text again in full, so the line leaves it out while the list stands. A command
  // line stays, cut short, above the full one.
  restated: boolean;
  count: string | null;
  elapsed: string | null;
  since: string | null;
  // Empty where the line says all there is, which it then wraps rather than cuts.
  entries: HeadEntry[];
}

type Line = Omit<HeadStrip, "entries" | "count">;

interface Telling {
  line: Line;
  // What unfolds under the line where this telling holds it.
  own: HeadEntry[];
  // What the list says of it where a sharper telling holds the line.
  behind: HeadEntry[];
}

const COMMAND_KINDS: ReadonlySet<string> = new Set(["background-work", "command"]);

function entry(key: string, over: Partial<HeadEntry>): HeadEntry {
  return { key, label: null, text: null, command: null, link: null, item: null, detail: "", ...over };
}

function joined(parts: readonly (string | null)[]): string {
  return parts.filter((part): part is string => part !== null && part !== "").join(" · ");
}

function timed(t: Translate, since: number | null, now: number): Pick<Line, "since" | "elapsed"> {
  return since === null
    ? { since: null, elapsed: null }
    : { since: t("todo.label.job_wait_since", { time: waitingMoment(since) }), elapsed: stoodFor(t, since, now) };
}

function line(over: Partial<Line> & Pick<Line, "icon" | "lead">): Line {
  return { tone: "quiet", link: null, item: null, text: "", code: false, restated: false, since: null, elapsed: null, ...over };
}

const WARNING = { tone: "warning", icon: "i-material-symbols-warning-outline" } as const;

function loopingTelling(t: Translate, item: TodoItem, now: number): Telling | null {
  const looping = item.place.jobLooping;

  if (looping === null || looping === undefined) return null;

  const said = t("todo.label.job_looping", { runs: looping.runs });
  const own = entry("looping", {
    command: looping.command,
    detail: joined([
      looping.failed === null ? null : t("todo.label.job_looping_failed", { failed: looping.failed }),
      t("todo.label.job_looping_changed", { time: waitingMoment(looping.changedAt) })
    ])
  });

  return {
    line: line({ ...WARNING, lead: said, text: shortCommand(looping.command), code: true, ...timed(t, looping.since, now) }),
    own: [own],
    behind: []
  };
}

function stalledTelling(t: Translate, item: TodoItem, now: number): Telling | null {
  const stalled = item.place.jobStalled;

  if (stalled === null || stalled === undefined) return null;

  const times = timed(t, stalled.since, now);

  return {
    line: line({ ...WARNING, lead: t("todo.label.job_stalled"), ...times }),
    own: [],
    behind: [entry("stalled", { label: t("todo.label.job_stalled"), detail: joined([times.since, times.elapsed]) })]
  };
}

function jobTelling(t: Translate, item: TodoItem, now: number): (Telling & { count: number }) | null {
  const waiting = item.place.jobWaiting;
  const words = jobWaitWords(t, waiting);

  if (waiting === null || waiting === undefined || words === null) return null;

  const parts = jobWaitDetail(t, item, now);
  const [first] = waiting.waits;
  const namesThing = COMMAND_KINDS.has(waiting.for) && first !== undefined;
  const code = namesThing && first.description === null && first.command !== null;
  const text = !namesThing ? (words.subject ?? "") : code ? shortCommand(first.command!) : parts[0]!.what;
  const things = waiting.waits.map((one, at) =>
    entry(parts[at]!.key, {
      text: one.description ?? (one.command === null ? parts[at]!.what : null),
      command: one.command,
      detail: parts[at]!.detail
    })
  );
  const many = things.length > 1;
  const since = waiting.since ?? first?.since ?? null;
  const times = timed(t, since, now);
  const lone = things[0];
  // A lone named thing with nothing beyond its words unfolds nothing: the line wraps them whole.
  const unfolds = lone !== undefined && (lone.command !== null || lone.detail !== "" || (!namesThing && lone.text !== null));
  const own = many ? things : unfolds ? [lone] : [];
  const head = namesThing ? words.head : joined([words.head, words.subject]);
  const behind =
    many ? things.map((one, at) => (at === 0 ? { ...one, label: head } : one))
    : [entry(lone?.key ?? waiting.for, { ...lone, label: head, detail: joined([lone?.detail ?? "", times.since, times.elapsed]) })];

  return {
    line: line({
      icon: "i-material-symbols-pending-outline",
      lead: words.head,
      text,
      code,
      restated: namesThing && !code && own.length > 0,
      ...times
    }),
    own,
    behind,
    count: words.parts
  };
}

// A command the job both waits for and keeps failing is listed once, with the wait's own figures under it.
function foldSameCommand(looping: Telling, waiting: Telling): void {
  const [failing] = looping.own;
  const named = shortCommand(failing!.command!);
  const at = waiting.behind.findIndex((one) => one.command !== null && shortCommand(one.command) === named);

  if (at === -1) return;

  const [same] = waiting.behind.splice(at, 1);
  const [next] = waiting.behind;

  // The wait's head stands on the first thing listed for it, so the one moving up takes it over.
  if (at === 0 && next !== undefined) waiting.behind[0] = { ...next, label: same!.label };

  looping.own[0] = { ...failing!, label: same!.label, text: same!.text, detail: joined([failing!.detail, same!.detail]) };
}

type ConditionWords = ReturnType<typeof waitingWords>;

function conditionTelling(t: Translate, wait: ConditionWords): Telling | null {
  if (wait === null) return null;

  const icon = "i-material-symbols-hourglass-empty";
  const [first] = wait.lines;

  if (first === undefined) {
    if (wait.note === null) return null;

    return {
      line: line({ icon, lead: t("todo.label.wait_note"), text: wait.note, restated: true }),
      own: [entry("note", { text: wait.note })],
      behind: [entry("note", { label: t("todo.label.wait_note"), text: wait.note })]
    };
  }

  const said = (one: typeof first): string => [one.form, one.come].filter((piece) => piece !== null && piece !== "").join(" ");
  const behind = wait.lines.map((one, at) =>
    entry(`condition-${at}`, {
      label: at === 0 ? t("todo.label.wait_condition") : null,
      link: one.item === null ? null : one.said,
      item: one.item,
      text: said(one)
    })
  );

  if (wait.note !== null) behind.push(entry("note", { label: t("todo.label.wait_note"), text: wait.note }));

  return {
    line: line({
      icon,
      lead: t("todo.label.wait_condition"),
      link: first.item === null ? null : first.said,
      item: first.item,
      text: joined([said(first), wait.note]),
      restated: true
    }),
    own: behind.length > 1 ? behind.map((one, at) => (at === 0 ? { ...one, label: null } : one)) : [],
    behind
  };
}

/** The one line the window keeps for what the item waits for or is stuck on: the sharpest telling holds it and every
 * other one stands in the list unfolded under it. Null where there is nothing to say. `wait` is the item's own wait
 * condition in words and `now` the clock in epoch seconds. */
export function headStrip(t: Translate, item: TodoItem, wait: ConditionWords, now: number): HeadStrip | null {
  const looping = loopingTelling(t, item, now);
  const job = jobTelling(t, item, now);

  if (looping !== null && job !== null) foldSameCommand(looping, job);

  const tellings = [looping, stalledTelling(t, item, now), job, conditionTelling(t, wait)].filter(
    (one): one is Telling => one !== null
  );
  const [holder, ...rest] = tellings;

  if (holder === undefined) return null;

  // Counted off the parts of the condition, since a met one is worded with a closing line that is no part.
  const count = job !== null ? job.count : (item.place.wait?.parts?.length ?? 0);

  return {
    ...holder.line,
    count: count > 1 ? t("todo.label.job_wait_parts", { n: count }) : null,
    entries: [...holder.own, ...rest.flatMap((one) => one.behind)]
  };
}

// A figure whose number a screen turns as it changes.
export interface HeadClock {
  text: string;
  value: number;
}

export interface HeadRow {
  key: "started" | "ended" | "worked" | "agent_wait" | "total" | "last_run" | "tools" | "tokens";
  label: string;
  // Null while the runs are being read.
  value: string | null;
  // The number the value writes, where it moves while the job runs.
  number: number | null;
  aside: string | null;
}

export interface HeadFigures {
  // The time beside the state: none to say, being read (a null text), a running job's clock or the time it took.
  time: HeadClock | { text: string | null; value: null } | null;
  done: string | null;
  rows: HeadRow[];
}

export interface HeadFiguresInput {
  // The item as its runs read it, where they are read.
  item: TodoItem;
  // Undefined before the runs are read, null where no job ran as a run of its own.
  lastJob: JobLine | null | undefined;
  lastJobTimes: Pick<ItemJob, "worked" | "waited"> | null;
  figures: ItemFigures | null | undefined;
  now: number;
}

const LABELS: Record<HeadRow["key"], string> = {
  started: "todo.label.head_started",
  ended: "todo.label.head_ended",
  worked: "todo.label.head_worked",
  agent_wait: "todo.label.head_agent_wait",
  total: "todo.label.head_total",
  last_run: "todo.label.head_last_run",
  tools: "todo.label.head_tools",
  tokens: "todo.label.head_tokens"
};

const NOTHING = "—";

function row(t: Translate, key: HeadRow["key"], value: string | null, over: Partial<HeadRow> = {}): HeadRow {
  return { key, label: t(LABELS[key]), value, number: null, aside: null, ...over };
}

function headTime(t: Translate, { item, lastJob, now }: HeadFiguresInput): HeadFigures["time"] {
  if (lastJob !== undefined && lastJob !== null && lastJob.finishedAt === null) {
    const value = Math.max(0, now - lastJob.startedAt);

    return { text: uptimeClock(value).replace(/^0/, ""), value };
  }

  // Unread runs may hold a running job's clock; an ended item's time is its own to say at once.
  if (lastJob === undefined && (item.seconds === null || jobGoingOn(item.place.state))) return { text: null, value: null };

  return item.seconds === null ? null : { text: spanClock(t, item.seconds), value: null };
}

/** The figures of the window's upper part: the time and end that stand beside the state, and the rows behind its
 * details button. A span of time already said by the same words is not said again. */
export function headFigures(t: Translate, input: HeadFiguresInput): HeadFigures {
  const { item, lastJob, lastJobTimes, figures } = input;
  const time = headTime(t, input);
  const done = item.done && item.doneAt !== null ? formatDayClock(item.doneAt) : null;
  const running = jobGoingOn(item.place.state);

  if (lastJob === undefined) {
    const keys: HeadRow["key"][] = ["started", ...(running ? [] : (["ended"] as const)), "worked", "agent_wait", "tools", "tokens"];

    return { time, done, rows: keys.map((key) => row(t, key, null)) };
  }

  const said = new Set<string>(time === null || time.text === null ? [] : [time.text]);
  // A span as words, or null where there is none or those words already stand.
  const span = (seconds: number | null): string | null => {
    if (seconds === null || seconds <= 0) return null;

    const words = spanClock(t, seconds);

    if (said.has(words)) return null;

    said.add(words);

    return words;
  };
  const rows: HeadRow[] = [];
  const ended = lastJob === null || lastJob.finishedAt === null ? null : formatDayClock(lastJob.finishedAt);

  if (lastJob !== null) rows.push(row(t, "started", formatDayClock(lastJob.startedAt)));
  if (ended !== null && ended !== done) rows.push(row(t, "ended", ended));

  if (lastJob === null && item.seconds === null && !running) {
    rows.push(row(t, "worked", t("todo.status.no_job_yet")));
  } else {
    const worked = span(figures?.total.seconds ?? (item.attempts > 1 ? null : (lastJobTimes?.worked ?? null)));
    const runs = item.attempts < 1 ? null : t(running ? "todo.label.head_run_number" : "room.label.runs_count", { n: item.attempts });

    if (worked !== null) rows.push(row(t, "worked", worked, { aside: runs }));
    else if (runs !== null) rows.push(row(t, "worked", runs));
  }

  const waited = figures?.waited ?? (item.attempts > 1 ? null : (lastJobTimes?.waited ?? null));

  if (waited !== null && waited > 0) rows.push(row(t, "agent_wait", spanClock(t, waited)));

  const total = span(item.seconds);

  if (total !== null) rows.push(row(t, "total", total));

  if (lastJob !== null && item.attempts > 1) {
    const took = lastJob.finishedAt === null ? null : span(lastJob.finishedAt - lastJob.startedAt);
    const worked = span(lastJobTimes?.worked ?? null);
    const waitedLast = (lastJobTimes?.waited ?? 0) > 0 ? spanClock(t, lastJobTimes!.waited!) : null;
    // Where only the last run waited, the item's own wait row has said it.
    const waitedSaid = rows.some((one) => one.key === "agent_wait" && one.value === waitedLast);
    const last = joined([
      took,
      worked === null ? null : t("todo.label.step_time", { time: worked }),
      waitedLast === null || waitedSaid ? null : t("todo.label.step_waited", { time: waitedLast })
    ]);

    if (last !== "") rows.push(row(t, "last_run", last));
  }

  if (lastJob !== null) {
    const written = writtenTokens(lastJob);

    rows.push(row(t, "tools", t("room.label.runs_count", { n: countText(lastJob.tools) }), { number: lastJob.tools }));
    rows.push(row(t, "tokens", written === null ? NOTHING : tokenText(written), { number: written }));
  }

  return { time, done, rows };
}
