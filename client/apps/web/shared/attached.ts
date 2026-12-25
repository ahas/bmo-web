// What the console's screens read of the attached services that fill its slots (docs/web.md, 「What fills a slot」).

import type { InviteView } from "@web/server-client";

/** One sentence or name, by language. */
export type ByLanguage = Readonly<Record<string, string>>;

export interface AttachedRoad {
  name: ByLanguage;
  // The sentences the road's service states of its own sign-in, by the ends of their keys.
  words: Readonly<Record<string, ByLanguage>>;
  // Its own sentences for a refusal, by the refusal's code.
  refusals: Readonly<Record<string, ByLanguage>>;
}

// What a service states of what a permanent delete takes of it.
export interface AttachedRemoval {
  unit?: ByLanguage;
  kinds: Readonly<Record<string, ByLanguage>>;
}

export interface Attached {
  // Whether anything speaks and hears.
  speech: boolean;
  // The chat roads, by each road's key.
  roads: Readonly<Record<string, AttachedRoad>>;
  // By each service's name.
  removals: Readonly<Record<string, AttachedRemoval>>;
  // The sentences the service that keeps the machines states, by the pack keys they stand in for.
  machines: Readonly<Record<string, ByLanguage>>;
}

export const NOTHING_ATTACHED: Attached = { speech: false, roads: {}, removals: {}, machines: {} };

/** An invitation as the join page reads it, the page's sentences the machines' service states by pack key. */
export type JoinView = InviteView & { machineWords: Readonly<Record<string, ByLanguage>> };

/** A stated sentence in one language, the English one where that language is not stated. */
export function statedIn(stated: ByLanguage | undefined, language: string): string | undefined {
  return stated?.[language] ?? stated?.en;
}

/** The roads' names in one language, by key. */
export function roadNames(attached: Attached, language: string): Record<string, string> {
  return sentencesIn(Object.fromEntries(Object.entries(attached.roads).map(([key, road]) => [key, road.name])), language);
}

/** Stated sentences in one language, by their keys. */
export function sentencesIn(stated: Readonly<Record<string, ByLanguage>>, language: string): Record<string, string> {
  return Object.fromEntries(Object.entries(stated).flatMap(([key, said]) => {
    const sentence = statedIn(said, language);

    return sentence === undefined ? [] : [[key, sentence]];
  }));
}

/** The roads' own refusal sentences in one language, by road key and then by code. */
export function roadRefusals(attached: Attached, language: string): Record<string, Record<string, string>> {
  return Object.fromEntries(Object.entries(attached.roads).map(([key, road]) => [key, sentencesIn(road.refusals, language)]));
}
