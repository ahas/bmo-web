import { createTodoTag } from "../../../utils/todo-tags";

import type { AccountTodoTag } from "#shared/types";

export default defineEventHandler(async (event): Promise<AccountTodoTag> => {
  await requireUserSession(event);

  return await createTodoTag(await readBody<unknown>(event));
});
