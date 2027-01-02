import { readTodoTags } from "../../../utils/todo-tags";

import type { AccountTodoTag } from "#shared/types";

// The tags of the accounts' lists (docs/web.md, the TODO panel's section): a member without the live section reads
// their own account's alone.
export default defineEventHandler(async (event): Promise<AccountTodoTag[]> => {
  await requireUserSession(event);

  return await readTodoTags(todoAccountOf(event));
});
