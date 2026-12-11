import type { Translate } from "./wording";

// A person's machines as the console's screens read them (docs/accounts.md, 「Invitations and a person's machine」):
// the account service's binding — the hub name the desktop app installed under, whether the hub holds it, its proof —
// beside agency's records of the nodes the account stands on, each named by the node service's name.

// The name the system gives a person's machine: their account's mark, `u<account>`, and for a later machine of theirs
// a mark of its own after it. It is the system's code, never a word its person is shown (docs/web.md, 「Settings」, the
// machine section).
const PERSON_MACHINE = /^u[0-9]+(?:-[0-9a-z]+)?$/;

/** What a screen calls one of the reader's machines, the `nth` of those the system named: such a PC is My PC, numbered
 * from the second, and a machine a person or an organisation named stands under that name. */
export function machineText(t: Translate, name: string, nth: number): string {
  if (!PERSON_MACHINE.test(name.trim())) return name;

  return nth <= 1 ? t("machines.label.own_pc") : t("machines.label.own_pc_numbered", { number: String(nth) });
}

/** Whether a name is one the system gave a person's machine. */
export function systemMachineName(name: string): boolean {
  return PERSON_MACHINE.test(name.trim());
}

/** The most UTF-16 units of the name a person gives one of their machines, the node service's own limit of a label
 * (its `crates/store/src/nodes.rs`, `LABEL_MOST`, counted by `checked_label`). */
export const NODE_NAME_MOST = 48;

/** Whether `name`, trimmed, is a name a machine may be given: one line of 1 to `NODE_NAME_MOST` UTF-16 units, which
 * is how a string's `length` counts, as the node service counts a label. */
export function nodeNameFits(name: string): boolean {
  const trimmed = name.trim();

  return trimmed !== "" && !/[\r\n]/.test(trimmed) && trimmed.length <= NODE_NAME_MOST;
}

/** One of agency's records of an account, a node it stands on, as the screens read it. */
export interface NodeRecordView {
  /** The node service's name of the node, which agency's record names it by. */
  node: string;
  /** The node service's label of it, or null where the node service does not list it. */
  label: string | null;
  /** Whether the node is connected now. */
  attached: boolean;
  /** Whether the node is the reader's own PC to name and take off the hub: personal to their account in the node service. */
  mine: boolean;
  own: boolean;
  coOwned: boolean;
  default: boolean;
}

/** What agency's records say of an account's machines, beside its binding. */
export interface PersonNodes {
  /** The node the binding is listed as by the node service, or null while it lists none. */
  node: string | null;
  /** The node service's label of that node, the PC's computer name for a desktop app's PC, or null while it lists none. */
  label?: string | null;
  /** Whether the bound node is the reader's own PC to name: personal to their account in the node service. */
  mine: boolean;
  /** Whether agency's record of the bound node is co-owned. */
  coOwned: boolean;
  /** Whether agency's record of the bound node is the account's default. */
  default: boolean;
  /** Agency's records of the account other than the bound node's. */
  designations: NodeRecordView[];
  /** Whether agency's record names the bound machine, read while the hub holds it. */
  nodeSettled?: boolean;
}

/** One machine of a person on the people tab's machines tab: a connection of theirs, read-only. */
export interface PersonMachineRow {
  /** The node service's name of the machine where it lists it, else the name it is connected under. */
  name: string;
  /** The node service's label of it, the PC's own name for a desktop app's PC, or null where it lists none. */
  label: string | null;
  /** Whether it is connected now. */
  attached: boolean;
  /** Whether it is the machine the account is bound to. */
  bound: boolean;
  /** How the bound machine is connected, while the hub holds it; null on any other row. */
  kind: "desktop" | "installed" | null;
  /** Whether agency holds no record of it yet: a connection that waits to be set as a node. */
  pending: boolean;
  own: boolean;
  coOwned: boolean;
  default: boolean;
}

/** One machine on a unit's machines group: a person's machine beside the person it is of. */
export interface UnitMachineRow extends PersonMachineRow {
  person: { user: string; name: string };
}
