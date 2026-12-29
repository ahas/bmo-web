import { changeTodoGoal } from "../../../utils/todo-goals";

import type { TodoGoal } from "#shared/types";

export default defineEventHandler(async (event): Promise<TodoGoal> => {
  await requireUserSession(event);

  return await changeTodoGoal(getRouterParam(event, "goal") ?? "", await readBody<unknown>(event));
});
