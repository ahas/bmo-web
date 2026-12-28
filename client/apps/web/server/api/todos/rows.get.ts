import type { TodoBoardRow } from "#shared/types";

// How many numbers one ask may carry: the items a burst of the job service's words named.
const ROWS_LIMIT = 50;

// Some lines of the TODO board, each as the board reads it and with the list it stands in, asked as `?ids=1,2,3`, those of one queue alone under `?queue=`: what
// the panel reads on a word naming the items it moved, rather than the whole board (docs/web.md, the TODO panel's
// section).
export default defineEventHandler(async (event): Promise<TodoBoardRow[]> => {
  await requireUserSession(event);

  const query = getQuery(event);

  return readBoardRows(idsOf(query.ids, ROWS_LIMIT), todoAccountOf(event), queueOf(query.queue));
});
