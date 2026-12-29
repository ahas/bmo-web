import { readTodoGoals } from "../../../utils/todo-goals";

import type { TodoGoal } from "#shared/types";

// The goals the global queue's headings stand on (docs/web.md, the TODO panel's section): a member without the live
// section reads their own account's alone.
export default defineEventHandler(async (event): Promise<TodoGoal[]> => {
  const signed = await signedInUser(event);

  return await readTodoGoals(todoAccountOf(event), signed.id);
});
