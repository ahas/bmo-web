import { consoleKey } from "./console-key";

import { statedIn } from "#shared/attached";
import { spokenLanguage, wording } from "#shared/wording";

import type { UnitAddress } from "./units";
import type { Attached, AttachedRemoval, AttachedRoad, ByLanguage } from "#shared/attached";
import type { components } from "@web/server-client";

// Whatever fills a slot the console asks (docs/boundary.md, 「Settings」): the attached service that states it, called
// under the console's key, as the attachments the console last read say. An empty slot is no unit.

type Attachment = components["schemas"]["Attachment"];

/** The slot of the engine that speaks and hears. */
export const SPEECH_SLOT = "receiver/speech";

/** The slot of the service that keeps the machines. */
export const MACHINES_SLOT = "agency/machines";

/** The slot of a chat road, filled with the road's key. */
export const ROAD_SLOT = "receiver/road";

// The sentences a service states that are read here, told apart by their keys' heads, which the readers go without.
const ROAD_WORDS = "messengers.message.";
const REFUSAL_WORDS = "messengers.refusal.";
const REMOVAL_UNIT_WORD = "removal.unit";
const REMOVAL_KIND_WORDS = "removal.kind.";
const MACHINE_WORDS = "machines.";
const MEMORY_SOURCE_WORDS = "memory.source.";

let kept: readonly Attachment[] = [];
let known = false;

/** Stands the attachments as the account service last listed them. */
export function keepAttachments(attachments: readonly Attachment[]): void {
  kept = attachments;
  known = true;
}

/** Whether the attachments have been read once: until then an empty slot says nothing. */
export function attachmentsKnown(): boolean {
  return known;
}

/** Stands the attachments as not read yet. */
export function forgetAttachments(): void {
  kept = [];
  known = false;
}

export function slotAt(slot: string, environment: Record<string, string | undefined> = process.env): UnitAddress | null {
  const filler = kept.find((one) => one.fills?.some((fill) => fill.slot === slot));

  return filler === undefined ? null : { address: filler.address.replace(/\/+$/, ""), token: consoleKey(environment) };
}

function statedUnder(one: Attachment | undefined, head: string): Record<string, ByLanguage> {
  return Object.fromEntries(Object.entries(one?.words ?? {}).flatMap(([key, said]) => (key.startsWith(head) ? [[key.slice(head.length), said] as const] : [])));
}

function machineWords(): Record<string, ByLanguage> {
  return statedUnder(kept.find((one) => one.fills?.some((fill) => fill.slot === MACHINES_SLOT)), MACHINE_WORDS);
}

/** The sentences the service that keeps the machines states of those the pack holds under a head, by pack key. */
export function machineSentences(head: string): Record<string, ByLanguage> {
  return Object.fromEntries(Object.entries(machineWords()).filter(([key]) => key.startsWith(head)));
}

/** A sentence about the machines as their service states it, else the pack's, in the console's language. */
export function machineWording(key: string): string {
  return statedIn(machineWords()[key], spokenLanguage()) ?? wording(key);
}

/** The sentence a service states of where the memories it writes under a key come from, or none. */
export function memorySourceSentence(key: string): string | undefined {
  const word = `${MEMORY_SOURCE_WORDS}${key}`;

  return statedIn(kept.find((one) => one.words?.[word] !== undefined)?.words?.[word], spokenLanguage());
}

/** What the screens read of the services that fill the console's slots. */
export function attachedSlots(): Attached {
  const roads: Record<string, AttachedRoad> = {};
  const removals: Record<string, AttachedRemoval> = {};

  for (const one of kept) {
    const unit = one.words?.[REMOVAL_UNIT_WORD];
    const kinds = statedUnder(one, REMOVAL_KIND_WORDS);

    if (unit !== undefined || Object.keys(kinds).length > 0) removals[one.service] = { unit, kinds };

    for (const fill of one.fills ?? []) {
      const key = fill.slot === ROAD_SLOT ? (fill.settings as Record<string, unknown> | undefined)?.key : undefined;

      if (typeof key !== "string") continue;

      roads[key] = { name: one.name, words: statedUnder(one, ROAD_WORDS), refusals: statedUnder(one, REFUSAL_WORDS) };
    }
  }

  return { speech: slotAt(SPEECH_SLOT) !== null, roads, removals, machines: machineWords() };
}
