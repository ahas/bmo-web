import { labelNode } from "./hardware";
import { codeOf } from "./person-node";

import type { ListedNode } from "./hardware";

/** How many labels are tried for one node: the name asked, then the name with a number after it. */
const LABEL_TRIES = 5;

/**
 * The node shown by `wanted`: the name itself, or with a number after it where another node reads alike, so a node is
 * never left unnamed for a clash. Where `onlyUnnamed` is set, a node a person already named is left as it stands.
 */
export async function nameNode(node: ListedNode, wanted: string, onlyUnnamed: boolean): Promise<void> {
  if (onlyUnnamed && node.label !== node.agentName && node.label !== node.name) return;

  for (let tried = 1; tried <= LABEL_TRIES; tried++) {
    try {
      await labelNode(node.name, tried === 1 ? wanted : `${wanted} (${tried})`);

      return;
    } catch (error) {
      if (codeOf(error) !== "label-taken") throw error;
    }
  }
}
