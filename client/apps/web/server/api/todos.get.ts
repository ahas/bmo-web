import { conditionsOf } from "../../app/domain/todos";

import type { TodoBoard } from "#shared/types";

// The TODO as it stands: the queue, what is waiting on the owner, and the finished ones as far back as the
// panel has asked for, narrowed by whatever conditions it carries, as bmo-job reads them. A search reaches
// every open item, not the page in hand. Asked as `?queue=`, the board holds that queue's items alone. Asked with
// `headings` and `folded`, each repeated, the finished ones are paged by heading and counted under each.
export default defineEventHandler(async (event): Promise<TodoBoard> => {
  await requireUserSession(event);

  const query = getQuery(event);

  return readTodoBoard({
    limit: doneLimit(query.done),
    query: searchedFor(query.q),
    conditions: conditionsOf(query),
    account: todoAccountOf(event),
    queue: queueOf(query.queue),
    headings: headingsOf(query.headings),
    folded: headingsOf(query.folded) ?? []
  });
});
