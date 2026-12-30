import type { TodoChoices } from "#shared/types";

// What the panel's conditions are picked from, read when they are opened. A member is answered from their own items.
export default defineEventHandler(async (event): Promise<TodoChoices> => {
  await requireUserSession(event);

  return readTodoChoices(todoAccountOf(event), queueOf(getQuery(event).queue));
});
