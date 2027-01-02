import { TODO_GOALS_WORD, TODO_TAGS_WORD, publishConsoleEvent } from "../utils/console-events";
import { followUnitStream } from "../utils/unit-stream";
import { unitAt, unitHeaders } from "../utils/units";

// bmo-job's word that a goal or a tag was set, changed or deleted, told to every open tab as the console's own
// `todo-goals` or `todo-tags` (docs/web.md, the TODO panel's section). The word carries nothing, since a goal and a tag
// are their account's: each tab reads what it views again. Both are said as the stream opens too, so a change made
// while bmo-job was away is read.

const KINDS = "goal.created,goal.changed,goal.deleted,tag.created,tag.changed,tag.deleted";
const WORDS = [["goal.", TODO_GOALS_WORD], ["tag.", TODO_TAGS_WORD]] as const;
const RETRY_CAP_MS = 60_000;

export default defineNitroPlugin((nitro) => {
  const aborted = new AbortController();
  const told = (word: string) => publishConsoleEvent(word, {});

  nitro.hooks.hook("close", () => aborted.abort());

  void followUnitStream({
    signal: aborted.signal,
    retryCapMs: RETRY_CAP_MS,
    asked: () => {
      const unit = unitAt("JOB");

      return unit === null ? null : { url: `${unit.address}/events?kinds=${KINDS}`, headers: { ...unitHeaders(unit), accept: "text/event-stream" } };
    },
    opened: () => WORDS.forEach(([, word]) => told(word)),
    failed: (error) => console.error("goals and tags: could not read bmo-job's events:", error),
    heard: (events) => {
      for (const [prefix, word] of WORDS) {
        if (events.some((event) => event.name.startsWith(prefix))) told(word);
      }
    }
  });
});
