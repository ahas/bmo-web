import { listSecrets, messengersOf } from "../../utils/account-service";
import { machineFacts } from "../../utils/hardware";
import { callerOf } from "../../utils/organization";

import type { MessengersView } from "../../utils/account-service";

type MessengerItem = MessengersView["items"][number] & { signIn?: { secret: string; fields: string[]; kept?: boolean } | null };

// The signed-in person's messenger accounts, each chat service with whether their organisation lets them use it, and
// the nodes an account read through a node may connect from, each with the host name its machine last read as, where
// it read one (docs/web.md, 「Settings」, the messengers section).
export default defineEventHandler(async (event): Promise<Omit<MessengersView, "items" | "nodes"> & { items: MessengerItem[]; nodes?: ((NonNullable<MessengersView["nodes"]>)[number] & { host?: string | null })[] | null }> => {
  const signed = await signedInUser(event);

  if (signed.id === null) return { items: [], nodes: [] };

  const read = await messengersOf(signed.id, callerOf(signed));
  const nodes = await withHosts(read.nodes);

  // Whether the person keeps what a service that signs their account in itself asks of them, read off the names in
  // their own folder of the secret store alone, an administrator's too (docs/web.md, 「Settings」, the messengers
  // section).
  if (!read.items.some((item) => item.signIn !== undefined && item.signIn !== null)) return { ...read, nodes };

  const kept = new Set((await listSecrets(String(signed.id), {}, true).catch(() => [])).map((secret) => secret.name));

  return { ...read, nodes, items: read.items.map((item) => (item.signIn ? { ...item, signIn: { ...item.signIn, kept: kept.has(item.signIn.secret) } } : item)) };
});

// Each node with its machine's host name from the node service's last reading, or none where it has read none or the
// node service cannot be read, which leaves the list as it stands.
async function withHosts(nodes: MessengersView["nodes"]): Promise<((NonNullable<MessengersView["nodes"]>)[number] & { host?: string | null })[] | null | undefined> {
  if (nodes === null || nodes === undefined || nodes.length === 0) return nodes;

  const facts = await machineFacts().catch((error: unknown) => {
    console.warn(`the nodes' host names could not be read: ${String(error)}`);

    return {};
  });

  return nodes.map((one) => ({ ...one, host: (facts as Record<string, { host: string | null } | undefined>)[one.node]?.host ?? null }));
}
