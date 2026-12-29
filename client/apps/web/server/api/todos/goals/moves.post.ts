import { moveTodoGoals } from "../../../utils/todo-goals";

import type { TodoGoalMoveRefusal } from "#shared/types";

export default defineEventHandler(async (event): Promise<{ refused: TodoGoalMoveRefusal[] }> => {
  await requireUserSession(event);

  return { refused: await moveTodoGoals(await readBody<unknown>(event)) };
});
