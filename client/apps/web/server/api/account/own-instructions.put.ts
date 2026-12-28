import { isRecord } from "#shared/answer-values";
import { wording } from "#shared/wording";

import { setOwnInstructions } from "../../utils/own-agents";

import type { OwnInstructionsChange, OwnInstructionsView } from "#shared/own-agents";

const isText = (value: unknown): value is string | null => value === null || typeof value === "string";
const isTexts = (value: unknown): value is Record<string, string | null> => isRecord(value) && Object.values(value).every(isText);

// A change of the reader's own instructions: `all`, and `agents` by an agent's name, each a text, or null or an empty
// one to remove it; what the body does not name stays (docs/web.md, 「Settings」, the own-agents section).
export default defineEventHandler(async (event): Promise<OwnInstructionsView> => {
  const body: unknown = await readBody(event).catch(() => null);

  if (!isRecord(body)) throw fail(400, wording("organization.error.bad_request"));

  const { all, agents = {} } = body;

  if (!(all === undefined || isText(all)) || !isTexts(agents)) throw fail(400, wording("organization.error.bad_request"));

  const change: OwnInstructionsChange = { agents, ...(all === undefined ? {} : { all }) };

  return await setOwnInstructions(await signedInUser(event), change);
});
