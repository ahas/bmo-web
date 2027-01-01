import { ADDRESS_KINDS, ICE_STATES, PEER_STATES, PERMISSION_STATES, UDP_STAGES } from "#shared/live-talk";

import type { UdpFailure, UdpPair } from "#shared/live-talk";

// What a browser says of a failed connection over UDP, as far as it may stand in a log line: the words and numbers
// known here, and nothing else of it.

const MOST_PAIRS = 16;
const MOST_ERRORS = 8;
const ERROR_NAME = /^[A-Za-z]{1,40}$/;

const codeOf = <T extends string>(codes: readonly T[], value: unknown): T | null => codes.find((code) => code === value) ?? null;
const countOf = (value: unknown): number | null => (Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : null);

function pairOf(said: unknown): Record<keyof UdpPair, string | number | null> {
  const pair = (said ?? {}) as Record<string, unknown>;

  return { local: codeOf(ADDRESS_KINDS, pair.local), remote: codeOf(ADDRESS_KINDS, pair.remote), sent: countOf(pair.sent), answered: countOf(pair.answered), asked: countOf(pair.asked) };
}

/** The report as it is logged, null where it names no stage known here. */
export function udpReport(said: Partial<Record<keyof UdpFailure, unknown>>): Record<keyof UdpFailure, unknown> | null {
  const stage = codeOf(UDP_STAGES, said.stage);

  if (stage === null) return null;

  return {
    stage,
    error: typeof said.error === "string" && ERROR_NAME.test(said.error) ? said.error : null,
    offerMs: countOf(said.offerMs),
    answerMs: countOf(said.answerMs),
    ice: codeOf(ICE_STATES, said.ice),
    connection: codeOf(PEER_STATES, said.connection),
    stunErrors: Array.isArray(said.stunErrors) ? said.stunErrors.slice(0, MOST_ERRORS).map(countOf) : [],
    localNetwork: codeOf(PERMISSION_STATES, said.localNetwork),
    pairs: Array.isArray(said.pairs) ? said.pairs.slice(0, MOST_PAIRS).map(pairOf) : null
  };
}
