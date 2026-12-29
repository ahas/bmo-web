import { deleteTodoGoal } from "../../../utils/todo-goals";

export default defineEventHandler(async (event): Promise<{ ok: true }> => {
  await requireUserSession(event);
  await deleteTodoGoal(getRouterParam(event, "goal") ?? "");

  return { ok: true };
});
