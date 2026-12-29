import { greetAsChosen } from "../../../utils/first-supervisor";

// One greeting heard before the first supervisor is made (docs/web.md, 「The start guide」), by the administrator alone.
export default defineEventHandler(async (event): Promise<{ text: string }> => {
  return await greetAsChosen(event, await requireAdministrator(event));
});
