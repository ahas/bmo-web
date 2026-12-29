import { listedRows } from "../../utils/agent-ownership";

// The repositories a goal of the global queue may name: the reader's own and those filed under a unit, by the names
// an item is filed to.
export default defineEventHandler(async (event): Promise<string[]> => {
  const signed = await signedInUser(event);

  return (await readRepositories((rows) => listedRows(rows, signed.id), event)).map((repository) => repository.name);
});
