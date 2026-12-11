import { fail } from "../../../../../utils/fail";
import { organizationFailure } from "../../../../../utils/organization";
import { ownerKeyOf } from "../../../../../utils/owner-key";
import { renameNodeJudged } from "../../../../../utils/person-node";

import { NODE_NAME_MOST, nodeNameFits } from "#shared/person-machine";
import { wording } from "#shared/wording";

import type { PersonMachine } from "../../../../../utils/person-node";

// One of the reader's own PCs shown by another name, from the settings' machine section (docs/web.md, 「Settings」, the
// machine section): the node service's label of the node, set where the node is personal to the reader's account. The
// route names no user, so no one reaches another person's machines through it.
export default defineEventHandler(async (event): Promise<PersonMachine> => {
  const key = ownerKeyOf(await signedInUser(event));
  const node = decodeURIComponent(String(getRouterParam(event, "node") ?? "")).trim();
  const body = (await readBody<{ label?: unknown } | null>(event).catch(() => null)) ?? {};
  const label = typeof body.label === "string" ? body.label.trim() : "";

  if (key === null) throw fail(404, wording("machines.error.no_account"));
  if (!nodeNameFits(label)) throw fail(400, wording("machines.error.node_name", { most: String(NODE_NAME_MOST) }));

  try {
    return await renameNodeJudged(key, node, label);
  } catch (error) {
    throw organizationFailure(error);
  }
});
