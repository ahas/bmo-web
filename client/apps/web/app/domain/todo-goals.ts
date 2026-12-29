import { countText } from "bmo-ui/app/domain/numbers";

import type { LentAction } from "~/domain/todo-lend";

// The goals the TODO panel's headings stand on (docs/web.md, the TODO panel's section), one screen for the global
// queue and every lent panel: each hands the panel the same functions over its own goals.

export type GoalState = "planned" | "active" | "done";

/** A goal as the panel reads it. `dueAt` is in epoch milliseconds; `account` stands where the goal is an account's,
 *  and `accountName` where that account is not the reader's. */
export interface PanelGoal {
  id: string;
  title: string;
  why: string;
  dueAt: number | null;
  state: GoalState;
  // The repositories it concerns; none means all of them.
  repositories: string[];
  progress: { done: number; total: number };
  account?: number | null;
  accountName?: string | null;
}

export interface GoalFields {
  title: string;
  why: string;
  dueAt: number | null;
  repositories: string[];
}

/** What the panel calls for its goals. A refused call rejects with `code` and `message`, the words shown. */
export interface TodoGoalApi {
  // Whether the reader may set, change and delete goals and move items between them.
  editable: boolean;
  // Narrows that to the goals and items of some accounts; absent where it holds for all.
  changes?: (account: number | null) => boolean;
  list: () => Promise<PanelGoal[]>;
  create: (fields: GoalFields) => Promise<PanelGoal>;
  change: (id: string, fields: Partial<GoalFields> & { state?: GoalState }) => Promise<PanelGoal>;
  remove: (id: string) => Promise<void>;
  // Null takes the item off every goal.
  move: (item: number, goal: string | null) => Promise<void>;
  repositories: () => Promise<string[]>;
  // Raises a new item, under a goal where one is named; absent where the screen raises none.
  raise?: (goal: PanelGoal | null) => void;
}

/** One heading of the panel: the lines whose group is `value` stand under it. */
export interface GoalHeading {
  value: string;
  title: string;
  line: string;
  detail: string;
  folded: boolean;
  progress: { done: number; all: number };
  menu?: LentAction[];
}

export interface GoalActs {
  // Which goals take a menu; every one where absent.
  changes?: (account: number | null) => boolean;
  raise?: (goal: PanelGoal) => void;
  edit: (goal: PanelGoal) => void;
  setState: (goal: PanelGoal, state: GoalState) => void;
  remove: (goal: PanelGoal) => void;
}

type Translate = (key: string, named?: Record<string, unknown>) => string;

const DAY = 86_400_000;
const STATES: readonly GoalState[] = ["active", "planned", "done"];
export const GOAL_STATE_LABELS: Record<GoalState, string> = { planned: "goal.status.planned", active: "goal.status.active", done: "goal.status.done" };

/** How many of the goal's items are not done. */
export function itemsLeft(goal: PanelGoal): number {
  return goal.progress.total - goal.progress.done;
}

/** Whether the reader may change a goal or an item of `account`, null where it is no account's. */
export function mayChange(api: Pick<TodoGoalApi, "editable" | "changes">, account: number | null): boolean {
  return api.editable && (api.changes?.(account) ?? true);
}

/** The goals an item of `account` may stand under: every goal that is no account's, and that account's own. */
export function movableGoals(goals: readonly PanelGoal[], account: number | null): PanelGoal[] {
  return goals.filter((goal) => goal.account === undefined || goal.account === null || goal.account === account);
}

/** A goal's title, with whose it is where it is not the reader's. */
export function goalName(goal: PanelGoal): string {
  return goal.accountName ? `${goal.title} · ${goal.accountName}` : goal.title;
}

function dueWord(due: number | null, t: Translate, now: number): string {
  if (due === null) return "";

  const left = Math.ceil((due - now) / DAY);

  if (left === 0) return t("goal.status.due_today");

  return left > 0 ? t("goal.status.due_left", { n: countText(left) }) : t("goal.status.due_past");
}

function menuOf(goal: PanelGoal, t: Translate, acts: GoalActs): LentAction[] {
  const raise = acts.raise;

  return [
    ...(raise === undefined || goal.state === "done" ? [] : [{ label: t("goal.action.new_job"), icon: "i-material-symbols-add", onSelect: () => raise(goal) }]),
    { label: t("common.action.edit"), icon: "i-material-symbols-edit-outline", onSelect: () => acts.edit(goal) },
    ...STATES.filter((state) => state !== goal.state).map((state) => ({
      label: t("goal.action.set_state", { state: t(GOAL_STATE_LABELS[state]) }),
      icon: "i-material-symbols-flag-outline",
      onSelect: () => acts.setState(goal, state)
    })),
    { label: t("goal.action.remove"), icon: "i-material-symbols-delete-outline", onSelect: () => acts.remove(goal) }
  ];
}

/** The headings in their order: the reader's own before others', each those under way first, then the planned, then
 *  the done ones standing folded. */
export function goalHeadings(goals: readonly PanelGoal[], options: { t: Translate; now: number; acts: GoalActs | null }): GoalHeading[] {
  const { t, now, acts } = options;
  const another = (goal: PanelGoal): boolean => goal.accountName !== undefined && goal.accountName !== null;
  const ordered = [false, true].flatMap((others) => STATES.flatMap((state) => goals.filter((goal) => another(goal) === others && goal.state === state)));

  return ordered.map((goal) => {
    const repositories = goal.repositories.length === 0 ? t("goal.label.all_repositories") : goal.repositories.join(", ");

    return {
      value: goal.id,
      title: goal.title,
      line: [goal.accountName, t(GOAL_STATE_LABELS[goal.state]), dueWord(goal.dueAt, t, now)].filter(Boolean).join(" · "),
      detail: [goal.why, `${t("goal.label.repositories")}: ${repositories}`].filter(Boolean).join("\n"),
      folded: goal.state === "done",
      progress: { done: goal.progress.done, all: goal.progress.total },
      ...(acts === null || acts.changes?.(goal.account ?? null) === false ? {} : { menu: menuOf(goal, t, acts) })
    };
  });
}

const goalAt = (id: string): string => `/api/todos/goals/${encodeURIComponent(id)}`;

/** The global queue's goals, over the console's own routes: the reader's own are theirs to change, and everyone's
 *  where they write the live section. */
export function consoleGoals(reader: number | null, writesAll: boolean): TodoGoalApi {
  return {
    editable: true,
    changes: (account) => writesAll || account === reader,
    list: () => $fetch<PanelGoal[]>("/api/todos/goals"),
    // An unset due day is left out of a new goal.
    create: ({ dueAt, ...body }) => $fetch<PanelGoal>("/api/todos/goals", { method: "POST", body: dueAt === null ? body : { ...body, dueAt } }),
    change: (id, body) => $fetch<PanelGoal>(goalAt(id), { method: "PATCH", body }),
    remove: async (id) => {
      await $fetch(goalAt(id), { method: "DELETE" });
    },
    move: async (item, goal) => {
      const { refused } = await $fetch<{ refused: { code: string; error: string }[] }>("/api/todos/goals/moves", { method: "POST", body: { ids: [item], goal } });
      const [first] = refused;

      if (first !== undefined) throw Object.assign(new Error(first.error), { code: first.code });
    },
    repositories: () => $fetch<string[]>("/api/todos/goal-repositories")
  };
}
