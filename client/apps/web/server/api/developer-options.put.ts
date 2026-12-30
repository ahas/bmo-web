import { developerOptionsOf } from "../utils/developer-options";
import { wording } from "#shared/wording";

import type { DeveloperOptionAsk, DeveloperOptionsView, OverrunKindLimit } from "#shared/developer-options";

// One change of the developer options (the agency's `docs/api.md`, 「settings」). The agency takes the target times as
// one list replacing what was set, so a change of one figure is written into the list it holds now. Which figures and
// names it takes is the agency's to say.
export default defineEventHandler(async (event): Promise<DeveloperOptionsView> => {
  await requireAdministrator(event);

  const body = await patchOf(askOf(await readBody<unknown>(event)));

  return developerOptionsOf(
    await agencyCall(agency().PATCH("/settings", { body }), { fields: { overrunLimits: "agents.error.overrun_minutes_refused" } })
  );
});

async function patchOf(ask: DeveloperOptionAsk): Promise<Record<string, unknown>> {
  if ("watch" in ask) return { overrunWatch: ask.watch };
  if ("liveReview" in ask) return { liveReview: ask.liveReview };

  return { overrunLimits: written(developerOptionsOf(await agencyCall(agency().GET("/settings"))).kinds, ask) };
}

function askOf(body: unknown): DeveloperOptionAsk {
  const { watch, liveReview, kind, repository, minutes } = (body ?? {}) as Record<string, unknown>;

  if (typeof watch === "boolean") return { watch };
  if (typeof liveReview === "boolean") return { liveReview };
  if (
    typeof kind === "string" &&
    (repository === null || (typeof repository === "string" && repository !== "")) &&
    (minutes === null || (typeof minutes === "number" && Number.isFinite(minutes)))
  ) {
    return { kind, repository, minutes };
  }

  throw fail(400, wording("common.error.bad_action"));
}

function written(kinds: OverrunKindLimit[], ask: Extract<DeveloperOptionAsk, { kind: string }>): Omit<OverrunKindLimit, "defaultMinutes">[] {
  const list = kinds.map(({ kind, minutes, repositories }) => ({ kind, minutes, repositories }));
  let limit = list.find((one) => one.kind === ask.kind);

  if (limit === undefined) {
    limit = { kind: ask.kind, minutes: null, repositories: {} };
    list.push(limit);
  }

  if (ask.repository === null) {
    limit.minutes = ask.minutes;
  } else {
    const { [ask.repository]: _replaced, ...others } = limit.repositories;

    limit.repositories = ask.minutes === null ? others : { ...others, [ask.repository]: ask.minutes };
  }

  return list;
}
