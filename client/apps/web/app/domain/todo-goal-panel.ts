import { countText } from "bmo-ui/app/domain/numbers";
import { useIsland } from "bmo-ui/app/domain/island";

import { useConfirm } from "~/domain/confirm";
import { refusalOf, refusalText } from "~/domain/refusal";
import { itemsLeft } from "~/domain/todo-goals";

import type { GoalState, PanelGoal, TodoGoalApi } from "~/domain/todo-goals";

// The goals one panel holds and the acts on them that need no form (docs/web.md, the TODO panel's section).

export function useTodoGoals(api: () => TodoGoalApi) {
  const { t } = useI18n();
  const island = useIsland(t);
  const askFirst = useConfirm();
  const goals = ref<PanelGoal[] | null>(null);
  const failure = ref("");
  const reading = ref(false);
  let generation = 0;

  onScopeDispose(() => { generation++; });

  function said(error: unknown, fallback: string): string {
    return refusalText(refusalOf(error), {}, t, t(fallback));
  }

  // The goals of a kept board, standing until a read answers.
  function seed(kept: PanelGoal[]): void {
    goals.value ??= kept;
  }

  // Answers whether this read is the one that stands.
  async function load(): Promise<boolean> {
    const mine = ++generation;

    reading.value = true;
    failure.value = "";
    try {
      const read = await api().list();

      if (mine !== generation) return false;

      goals.value = read;

      return true;
    } catch (error) {
      if (mine === generation) failure.value = said(error, "goal.error.load_failed");

      return false;
    } finally {
      if (mine === generation) reading.value = false;
    }
  }

  // Answers whether the act went through.
  async function attempt(act: () => Promise<unknown>): Promise<boolean> {
    try {
      await act();

      return true;
    } catch (error) {
      island.fail(error, said(error, "goal.error.failed"));

      return false;
    }
  }

  // A goal's state is a word about the outcome, never a count of its items: setting it done while items still stand
  // says how many stand, and asks.
  async function setState(goal: PanelGoal, state: GoalState): Promise<void> {
    const left = itemsLeft(goal);

    if (
      state === "done" &&
      left > 0 &&
      !(await askFirst({
        title: t("goal.title.finish"),
        item: goal.title,
        effect: t("goal.message.left", { n: countText(left) }),
        confirm: t("goal.action.set_state", { state: t("goal.status.done") })
      }))
    )
      return;

    if (await attempt(() => api().change(goal.id, { state }))) await load();
  }

  async function remove(goal: PanelGoal): Promise<void> {
    const left = itemsLeft(goal);
    const effect = t("goal.message.remove_effect");

    if (
      !(await askFirst({
        title: t("goal.title.remove"),
        item: goal.title,
        effect: left > 0 ? `${effect} · ${t("goal.message.left", { n: countText(left) })}` : effect,
        confirm: t("common.action.delete")
      }))
    )
      return;

    if (await attempt(() => api().remove(goal.id))) await load();
  }

  return { goals, failure, reading, seed, load, attempt, setState, remove };
}
