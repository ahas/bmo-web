import { deleteTodoTag } from "../../../utils/todo-tags";

export default defineEventHandler(async (event): Promise<{ ok: true }> => {
  await requireUserSession(event);
  await deleteTodoTag(getRouterParam(event, "tag") ?? "");

  return { ok: true };
});
