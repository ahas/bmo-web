import { refusalReason } from "./units";
import { done } from "./unit-answer";
import { job, jobCall } from "./job";
import { JOB_CODES } from "./job-codes";
import { fail } from "./fail";
import { shownName, userOf } from "./account-service";
import { recordOrEmpty } from "#shared/answer-values";
import { wording } from "#shared/wording";

import type { components } from "bmo-job-client";
import type { TodoGoal, TodoGoalMoveRefusal } from "#shared/types";

// The global queue's goals, as bmo-job keeps them (its `docs/api.md`, 「Goals」). Every call is made for the
// signed-in person, whose own relations bmo-job judges; a project's goals stand in its own list and are not these.

type Goal = components["schemas"]["Goal"];
type GoalState = components["schemas"]["GoalState"];

// A read or a change of another's goal is refused by bmo-job as forbidden, which is said as such.
const REFUSED = { passStatus: [403] };

const STATES: readonly GoalState[] = ["planned", "active", "done"];

function goalRow(goal: Goal, account: number): TodoGoal {
  const { id, title, why, dueAt, state, position, repositories, progress } = goal;

  return { id, account, accountName: null, title, why, dueAt: dueAt ?? null, state, position, repositories, progress };
}

function ownRow(goal: Goal): TodoGoal {
  if (goal.account === null || goal.account === undefined) throw fail(404, wording("job.error.unknown_goal"));

  return goalRow(goal, goal.account);
}

// Each account's name as the console shows it, empty where the account service holds none it can say.
async function namesOf(accounts: readonly number[]): Promise<Map<number, string>> {
  return new Map(await Promise.all(accounts.map(async (account) => {
    const user = await userOf(account).catch(() => null);

    return [account, user === null ? "" : shownName(user)] as const;
  })));
}

/** The accounts' goals the reader views, in their lists' order: one account's where named. Another's goal says whose
 * it is. */
export async function readTodoGoals(account: number | null, reader: number | null): Promise<TodoGoal[]> {
  const page = await jobCall(job().GET("/goals", { params: { query: account === null ? {} : { account } } }), REFUSED);
  const goals = page.items.flatMap((goal) => (goal.account === null || goal.account === undefined ? [] : [goalRow(goal, goal.account)]));
  const names = await namesOf([...new Set(goals.flatMap((goal) => (goal.account === reader ? [] : [goal.account])))]);

  return goals.map((goal) => ({ ...goal, accountName: names.get(goal.account) ?? null }));
}

/** The goal of an account's list, or null where there is none the reader views. */
export async function readTodoGoal(id: string): Promise<TodoGoal | null> {
  const goal = await Promise.resolve()
    .then(async () => await jobCall(job().GET("/goals/{goalId}", { params: { path: { goalId: id } } })))
    .catch(() => null);

  return goal === null || goal.account === null || goal.account === undefined ? null : goalRow(goal, goal.account);
}

interface GoalFields {
  title?: string;
  why?: string;
  dueAt?: number | null;
  repositories?: string[];
  state?: GoalState;
}

// The fields of a goal a screen sent, each of its own shape; anything else in the body is left behind.
function goalFieldsOf(body: unknown): GoalFields {
  const held = recordOrEmpty(body);
  const fields: GoalFields = {};
  const refused = () => fail(400, wording("common.error.bad_action"));

  for (const name of ["title", "why"] as const) {
    const value = held[name];

    if (value === undefined) continue;
    if (typeof value !== "string") throw refused();

    fields[name] = value;
  }

  if (held.dueAt !== undefined) {
    if (held.dueAt !== null && !Number.isSafeInteger(held.dueAt)) throw refused();

    fields.dueAt = held.dueAt as number | null;
  }

  if (held.repositories !== undefined) {
    if (!Array.isArray(held.repositories) || !held.repositories.every((one) => typeof one === "string")) throw refused();

    fields.repositories = held.repositories as string[];
  }

  if (held.state !== undefined) {
    const state = STATES.find((one) => one === held.state);

    if (state === undefined) throw refused();

    fields.state = state;
  }

  return fields;
}

/** Sets a goal in the person's own list, which bmo-job takes a goal naming no list to join. */
export async function createTodoGoal(body: unknown, setBy: string): Promise<TodoGoal> {
  const { title, why, dueAt, repositories, state } = goalFieldsOf(body);

  if (title === undefined || state !== undefined) throw fail(400, wording("common.error.bad_action"));

  return ownRow(await jobCall(job().POST("/goals", { body: { title, why, dueAt, repositories, setBy } }), REFUSED));
}

// Refuses a scope's goal before a write reaches it.
async function requireAccountGoal(id: string): Promise<void> {
  ownRow(await jobCall(job().GET("/goals/{goalId}", { params: { path: { goalId: id } } }), REFUSED));
}

export async function changeTodoGoal(id: string, body: unknown): Promise<TodoGoal> {
  await requireAccountGoal(id);

  return ownRow(await jobCall(job().PATCH("/goals/{goalId}", { params: { path: { goalId: id } }, body: goalFieldsOf(body) }), REFUSED));
}

export async function deleteTodoGoal(id: string): Promise<void> {
  await requireAccountGoal(id);
  await done(job().DELETE("/goals/{goalId}", { params: { path: { goalId: id } } }), { ...REFUSED, codes: JOB_CODES });
}

/**
 * Moves items to a goal, or off every goal where `goal` is null. A move made here is a person's, so it changes a
 * place a person decided. Each item refused is answered with the pack's sentence for its code.
 */
export async function moveTodoGoals(body: unknown): Promise<TodoGoalMoveRefusal[]> {
  const { ids, goal } = recordOrEmpty(body);

  if (!Array.isArray(ids) || !ids.every((id) => Number.isSafeInteger(id)) || (goal !== null && typeof goal !== "string")) {
    throw fail(400, wording("common.error.bad_action"));
  }

  const moved = await jobCall(job().POST("/goal-moves", { body: { ids: ids as number[], goal, byPerson: true } }), REFUSED);

  return moved.refused.map((refused) => {
    const coded = JOB_CODES[refused.code];

    return { id: refused.itemId, code: refused.code, error: coded === undefined ? refusalReason(refused, 409, false) : wording(coded) };
  });
}
