import { fail } from "../../../utils/fail";
import { machineFacts } from "../../../utils/hardware";
import { ownerKeyOf } from "../../../utils/owner-key";
import { personMachine } from "../../../utils/person-node";

import { wording } from "#shared/wording";

import type { MachineFacts } from "#shared/hardware";

// What the last readings say of the reader's own machines, the bound one's and every node they stand on, by the
// node's name, for the settings' machine section's list (docs/web.md, 「Settings」, the machine section). Read apart
// from the machines so a change of one never drops them; where the node service cannot be read, none are answered.
export default defineEventHandler(async (event): Promise<Record<string, MachineFacts>> => {
  const key = ownerKeyOf(await signedInUser(event));

  if (key === null) throw fail(404, wording("machines.error.no_account"));

  try {
    const [machine, facts] = await Promise.all([personMachine(key), machineFacts()]);
    const mine = [machine.node, ...machine.designations.map((one) => one.node)].filter((one): one is string => typeof one === "string");

    return Object.fromEntries(mine.filter((node) => facts[node] !== undefined).map((node) => [node, facts[node]!]));
  } catch (error) {
    console.error(`account ${key}: its machines' readings could not be read: ${String(error)}`);

    return {};
  }
});
