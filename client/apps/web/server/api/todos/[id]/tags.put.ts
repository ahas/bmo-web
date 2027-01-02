import { putTodoTags } from "../../../utils/todo-tags";

export default defineEventHandler(async (event): Promise<{ ok: true }> => {
  await requireUserSession(event);
  await putTodoTags(Number(getRouterParam(event, "id")), await readBody<unknown>(event));

  return { ok: true };
});
