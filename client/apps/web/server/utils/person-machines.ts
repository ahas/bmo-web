import { relationsHold, userNode } from "./account-service";
import { listedNodes } from "./hardware";
import { allRecords, nodeOfAgent } from "./person-node";

import type { PersonMachineRow } from "#shared/person-machine";
import type { UserNode } from "@web/server-client";

// A person's machines as the people tab's machines tab reads them (docs/web.md, 「System and organisation」, the people
// tab): agency's records of the account, each named by the node service's name and joined to the node list, and the
// machine the account is bound to once, even where the node service lists none. A reader sees the rows they hold
// `admin` on, `agency/node:<name>`, asked in one call: a platform administrator holds it on every node, and a head
// above the owner on the owner's nodes, since agency writes `owner` for each record.

const NODE = "agency/node";

// The rows of the account before any is held back: the bound machine first, then agency's other records in its order.
async function machineRows(user: string, binding: UserNode): Promise<PersonMachineRow[]> {
  const [nodes, records] = await Promise.all([listedNodes(), allRecords()]);
  const mine = records.filter((one) => one.owner === user);
  const agent = typeof binding.agent === "string" ? binding.agent : null;
  const listedBound = agent === null ? null : nodeOfAgent(nodes, agent);
  const boundRecord = mine.find((one) => (listedBound === null ? one.node === agent : one.node === listedBound.name));
  const rows: PersonMachineRow[] = [];

  if (agent !== null) {
    const name = boundRecord?.node ?? listedBound?.name ?? agent;
    const listed = nodes.find((one) => one.name === name) ?? listedBound;

    rows.push({
      name,
      label: listed?.label ?? null,
      attached: listed === undefined || listed === null ? binding.attached : listed.connected,
      bound: true,
      kind: binding.attached ? (binding.kind ?? null) : null,
      pending: boundRecord === undefined,
      own: boundRecord?.marks.own ?? false,
      coOwned: boundRecord?.marks.coOwned ?? false,
      default: boundRecord?.marks.default ?? false
    });
  }

  for (const record of mine) {
    if (record === boundRecord) continue;

    const listed = nodes.find((one) => one.name === record.node);

    rows.push({ name: record.node, label: listed?.label ?? null, attached: listed?.connected === true, bound: false, kind: null, pending: false, ...record.marks });
  }

  return rows;
}

/** The account's machines the reader holds `admin` on, one check for every row. */
export async function personMachineRows(user: string, reader: number): Promise<PersonMachineRow[]> {
  const rows = await machineRows(user, await userNode(user));
  const held = await relationsHold(rows.map((row) => ({ subject: `user:${reader}`, relation: "admin", object: `${NODE}:${row.name}` })));

  return rows.filter((_, at) => held[at] === true);
}
