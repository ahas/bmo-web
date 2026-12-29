import { createTodoGoal } from "../../../utils/todo-goals";

import type { TodoGoal } from "#shared/types";

export default defineEventHandler(async (event): Promise<TodoGoal> => {
  const signed = await signedInUser(event);

  return await createTodoGoal(await readBody<unknown>(event), signed.name);
});
