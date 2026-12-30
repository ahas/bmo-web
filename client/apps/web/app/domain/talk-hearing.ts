import type { GroupSeat } from "#shared/live-talk";

// How loud the reader hears each person of a talk of several, or not at all (docs/web.md, 「The talk of several」):
// a choice of this browser alone, which no server is told.

export interface Hearing {
  // In percent of the sound as it was sent.
  volume: number;
  muted: boolean;
}

export const MAX_VOLUME = 200;

export const AS_SENT: Hearing = { volume: 100, muted: false };

export interface HearingStore {
  read: (person: string) => Hearing;
  keep: (person: string, hearing: Hearing) => void;
}

/** The gain a seat is played at. */
export const gainOf = ({ volume, muted }: Hearing, deafened: boolean): number => (deafened || muted ? 0 : volume / 100);

/** Who a seat is, for a choice to find them in a later talk. A guest's view tells a name and whether it is a
 * supervisor's alone. */
export function personOf({ server, agentName, account, supervisor, name }: GroupSeat): string {
  if (server !== undefined) return JSON.stringify(["server", server, ...(typeof agentName === "string" ? ["agent", agentName] : ["name", name])]);
  if (typeof agentName === "string") return JSON.stringify(["agent", agentName]);
  if (typeof account === "number") return JSON.stringify(["account", account]);

  return JSON.stringify([supervisor === true ? "supervisor" : "name", name]);
}

const HEARING_KEY = "bmo-web.talk-hearing";

/** What this browser keeps for the account reading, or for itself where nobody is signed in. */
export function keptHearing(account: () => number | null): HearingStore {
  const key = (): string => {
    const id = account();

    return id === null ? HEARING_KEY : `${HEARING_KEY}.${id}`;
  };

  return {
    read: (person) => keptAt(key()).get(person) ?? AS_SENT,
    keep(person, hearing) {
      const at = key();
      // Read again, so that what another tab kept since is not lost.
      const kept = keptAt(at);

      if (hearing.volume === AS_SENT.volume && hearing.muted === AS_SENT.muted) kept.delete(person);
      else kept.set(person, hearing);

      try {
        window.localStorage.setItem(at, JSON.stringify(Object.fromEntries(kept)));
      } catch {
        // A browser that refuses storage still hears as chosen in this talk.
      }
    }
  };
}

function keptAt(key: string): Map<string, Hearing> {
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(key) ?? "{}");

    if (typeof kept !== "object" || kept === null) return new Map();

    return new Map(Object.entries(kept).filter((entry): entry is [string, Hearing] => isHearing(entry[1])));
  } catch {
    return new Map();
  }
}

function isHearing(value: unknown): value is Hearing {
  if (typeof value !== "object" || value === null || !("volume" in value) || !("muted" in value)) return false;

  return typeof value.volume === "number" && value.volume >= 0 && value.volume <= MAX_VOLUME && typeof value.muted === "boolean";
}
