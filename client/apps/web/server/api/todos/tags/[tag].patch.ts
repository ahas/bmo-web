import { changeTodoTag } from "../../../utils/todo-tags";

import type { AccountTodoTag } from "#shared/types";

export default defineEventHandler(async (event): Promise<AccountTodoTag> => {
  await requireUserSession(event);

  return await changeTodoTag(getRouterParam(event, "tag") ?? "", await readBody<unknown>(event));
});
