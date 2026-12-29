import { describe, expect, test } from "bun:test";

import { goalHeadings, itemsLeft, mayChange, movableGoals } from "../../../apps/web/app/domain/todo-goals";

import type { GoalActs, GoalState, PanelGoal } from "../../../apps/web/app/domain/todo-goals";

const t = (key: string, named?: Record<string, unknown>): string => (named === undefined ? key : `${key} ${JSON.stringify(named)}`);

function goal(id: string, state: GoalState, more: Partial<PanelGoal> = {}): PanelGoal {
  return { id, title: id, why: "", dueAt: null, state, repositories: [], progress: { done: 1, total: 4 }, ...more };
}

const acts: GoalActs = { edit: () => {}, setState: () => {}, remove: () => {} };

describe("the goals a panel heads its items by", () => {
  test("stand those under way, then the planned, then the done folded, the reader's before others'", () => {
    const headings = goalHeadings(
      [goal("theirs", "active", { accountName: "tester" }), goal("done", "done"), goal("planned", "planned"), goal("active", "active")],
      { t, now: 0, acts: null }
    );

    expect(headings.map((one) => [one.value, one.folded])).toEqual([["active", false], ["planned", false], ["done", true], ["theirs", false]]);
    expect(headings[0]!.progress).toEqual({ done: 1, all: 4 });
    expect(headings.some((one) => one.menu !== undefined)).toBe(false);
  });

  test("take a menu only where the reader may change them, with no new job where the screen raises none", () => {
    const [own, other] = goalHeadings(
      [goal("own", "active", { account: 1 }), goal("other", "active", { account: 2, accountName: "tester" })],
      { t, now: 0, acts: { ...acts, changes: (account) => account === 1 } }
    );
    const labels = own!.menu!.map((one) => one.label);

    expect(other!.menu).toBeUndefined();
    expect(labels).not.toContain("goal.action.new_job");
    expect(labels.filter((label) => label.startsWith("goal.action.set_state"))).toHaveLength(2);
  });

  test("offer an item only the goals of its account, and those no account holds", () => {
    const goals = [goal("own", "active", { account: 1 }), goal("other", "active", { account: 2 }), goal("shared", "active")];

    expect(movableGoals(goals, 1).map((one) => one.id)).toEqual(["own", "shared"]);
  });

  test("count what still stands and refuse changes where the screen is not editable", () => {
    expect(itemsLeft(goal("own", "active"))).toBe(3);
    expect(mayChange({ editable: false }, 1)).toBe(false);
    expect(mayChange({ editable: true, changes: (account) => account === 1 }, 2)).toBe(false);
  });
});
