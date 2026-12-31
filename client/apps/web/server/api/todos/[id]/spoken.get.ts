import { readsRoom } from "../../../utils/room-reach";

import type { TodoSpokenLine } from "#shared/types";

// What was said aloud in an item's conversation, to a reader of the room each line stands in and to nobody else
// (docs/web.md, the TODO modal's 「오간 대화」). `wait` has what was never heard or mended done first.
export default defineEventHandler(async (event): Promise<TodoSpokenLine[]> => {
  await requireUserSession(event);

  const lines = await readTodoSpoken(requireTodoId(event), getQuery(event).wait !== undefined);
  // A room that cannot be judged is not read.
  const readable = await Promise.all(lines.map((line) => readsRoom(event, line.roomId).catch(() => false)));

  return lines.filter((_, at) => readable[at]);
});
