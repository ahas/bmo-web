import { wording } from "#shared/wording";

import { chainEntry, resolveChain, setChainDelegation, setChainValue } from "./account-service";
import { fail } from "./fail";
import { callerOf } from "./organization";
import { unitNamed } from "./chain-names";
import { isDelegation } from "./organisation-supply";

import type { SignedIn } from "./accounts";
import type { ChainDelegation, CreditAllowance, CreditAllowanceView } from "#shared/organisation-supply";

// A person's monthly credit allowance (docs/accounts.md, 「How an order is resolved」): the account service's narrowing
// amount kind, read and written on the chain's own routes as the signed-in login, so who writes a link and a lock above
// it are the account service's word. Its value is a whole number of credits or `unlimited`.

const KIND = "supply.credit-allowance";
const UNLIMITED = "unlimited";

/** Whether a value is an allowance a link may write: `unlimited` or a whole number of credits, none below nothing. */
export function isCreditAllowance(value: unknown): value is CreditAllowance {
  return value === UNLIMITED || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
}

// The allowance a chain value names; a value out of the shape leaves nothing said.
function allowanceOf(value: unknown): CreditAllowance | null {
  return isCreditAllowance(value) ? value : null;
}

// What two allowances leave together: the smaller, `unlimited` narrowing nothing.
function narrowed(one: CreditAllowance, other: CreditAllowance): CreditAllowance {
  if (one === UNLIMITED) return other;
  if (other === UNLIMITED) return one;

  return Math.min(one, other);
}

/** The allowance as it stands at a link, `platform`, `unit:{id}` or `person:{id}`. */
export async function creditAllowanceAt(link: string, signed: SignedIn): Promise<CreditAllowanceView> {
  const entry = await chainEntry(KIND, link, callerOf(signed));
  const own = allowanceOf(entry.value);
  let above: CreditAllowance = UNLIMITED;

  if (link !== "platform") {
    const subject = link.startsWith("person:") ? { person: link.slice("person:".length) } : { unit: Number(link.slice("unit:".length)) };
    const resolved = await resolveChain(KIND, subject, link);

    above = resolved.layers.filter((layer) => layer.link !== link).reduce<CreditAllowance>((left, layer) => narrowed(left, allowanceOf(layer.value) ?? UNLIMITED), UNLIMITED);
  }

  return {
    stands: own === null ? above : narrowed(above, own),
    above,
    own,
    delegation: entry.delegation,
    writable: entry.writable,
    lockedBy: entry.lockedBy ?? null,
    locker: await unitNamed(entry.lockedBy)
  };
}

/** The allowance written at a link, null to follow above, and its delegation set, either or both. */
export async function changeCreditAllowance(link: string, change: { allowance?: CreditAllowance | null; delegation?: ChainDelegation }, signed: SignedIn): Promise<void> {
  if (change.allowance === undefined && change.delegation === undefined) throw fail(400, wording("organization.error.bad_request"));

  const caller = callerOf(signed);

  if (change.allowance !== undefined) await setChainValue(KIND, link, change.allowance, caller);
  if (change.delegation !== undefined) await setChainDelegation(KIND, link, change.delegation, caller);
}

/** What a request body names: its allowance, a number or `unlimited` or null to follow above, and its delegation, each
 * undefined where the body says nothing valid of it. */
export function allowanceBody(body: unknown): { allowance?: CreditAllowance | null; delegation?: ChainDelegation } {
  const said = (body ?? {}) as { allowance?: unknown; delegation?: unknown };

  return {
    allowance: said.allowance === null ? null : isCreditAllowance(said.allowance) ? said.allowance : undefined,
    delegation: isDelegation(said.delegation) ? said.delegation : undefined
  };
}
