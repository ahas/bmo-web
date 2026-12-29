import { TODO_GOALS_WORD, publishConsoleEvent } from "../utils/console-events";
import { followUnitStream } from "../utils/unit-stream";
import { unitAt, unitHeaders } from "../utils/units";

// bmo-job's word that a goal was set, changed or deleted, told to every open tab as the console's own `todo-goals`
// (docs/web.md, the TODO panel's section). The word carries nothing, since a goal is its account's: each tab reads the
// goals it views again. It is said as the stream opens too, so a change made while bmo-job was away is read.

const KINDS = "goal.created,goal.changed,goal.deleted";
const RETRY_CAP_MS = 60_000;

export default defineNitroPlugin((nitro) => {
  const aborted = new AbortController();
  const told = () => publishConsoleEvent(TODO_GOALS_WORD, {});

  nitro.hooks.hook("close", () => aborted.abort());

  void followUnitStream({
    signal: aborted.signal,
    retryCapMs: RETRY_CAP_MS,
    asked: () => {
      const unit = unitAt("JOB");

      return unit === null ? null : { url: `${unit.address}/events?kinds=${KINDS}`, headers: { ...unitHeaders(unit), accept: "text/event-stream" } };
    },
    opened: told,
    failed: (error) => console.error("goals: could not read bmo-job's events:", error),
    heard: (events) => {
      if (events.some((event) => event.name.startsWith("goal."))) told();
    }
  });
});
