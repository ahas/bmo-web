import { avatarFor } from "./avatars";
import { agentAvatar } from "./room";

import type { AvatarProps } from "@nuxt/ui";
import type { AvatarIndex } from "./avatars";
import type { GroupTalkState } from "./group-talk-room";
import type { LiveForwardness } from "#shared/axes";
import type { GroupSeat } from "#shared/live-talk";
import type { Translate } from "#shared/wording";

// How the seats of a talk of several are drawn (docs/web.md, 「The talk of several」): one set of seat parts, which the
// looks only arrange differently.

export const TALK_LOOKS = ["tiles", "rows", "strip"] as const;

export type TalkLook = (typeof TALK_LOOKS)[number];

/** The words of each participation level. */
export const FORWARDNESS_WORDS: Record<LiveForwardness, string> = {
  asked: "agents.label.live_forwardness_asked",
  pauses: "agents.label.live_forwardness_pauses",
  free: "agents.label.live_forwardness_free"
};

const LOOK_KEY = "bmo-web.talk-look";

const keyOf = (account: number | null): string => (account === null ? LOOK_KEY : `${LOOK_KEY}.${account}`);

export function keptTalkLook(account: number | null): TalkLook {
  try {
    const kept = window.localStorage.getItem(keyOf(account));

    return TALK_LOOKS.find((one) => one === kept) ?? "tiles";
  } catch {
    return "tiles";
  }
}

/** The look a reader chose, kept in this browser under their account, or under the browser for one with none. */
export function useTalkLook(account: () => number | null) {
  const look = ref<TalkLook>("tiles");

  // Read once mounted: a page drawn on the server knows nothing of this browser.
  onMounted(() => {
    watch(account, (id) => (look.value = keptTalkLook(id)), { immediate: true });
  });

  function choose(next: TalkLook): void {
    look.value = next;

    try {
      window.localStorage.setItem(keyOf(account()), next);
    } catch {
      // A browser that refuses storage still shows what was picked for this talk.
    }
  }

  return { look, choose };
}

/** The seats a screen draws: who sits, and the reader's own supervisors taken out, which only they put back. */
export const shownSeats = (seats: readonly GroupSeat[]): GroupSeat[] => seats.filter((seat) => !seat.out || (seat.mine && isSupervisor(seat)));

export const isSupervisor = (seat: GroupSeat): boolean => seat.supervisor === true || typeof seat.agentName === "string";

/** A line of the talk's screen; `saying` marks words still being said. */
export interface TalkLine {
  key: string;
  name: string;
  words: string;
  saying?: boolean;
}

/** What the seats are now saying, a line each under the seat's name. */
export function sayingLines({ talk, words }: Pick<GroupTalkState, "talk" | "words">): TalkLine[] {
  return [...words].flatMap(([seat, { text }]) => {
    const name = talk?.seats.find((one) => one.seat === seat)?.name;

    return name === undefined ? [] : [{ key: `saying:${seat}`, name, words: text, saying: true }];
  });
}

/** The person's seat a room's line was said from: by their account for one of this server's, else by name. */
export function seatOfLine(seats: readonly GroupSeat[], line: { personKey?: string; senderName: string }): number | undefined {
  const people = seats.filter((seat) => !isSupervisor(seat));
  const ours = (seat: GroupSeat): boolean => !seat.guest && seat.server === undefined && typeof seat.account === "number";

  return (people.find((seat) => ours(seat) && `a${seat.account}` === line.personKey) ?? people.find((seat) => !ours(seat) && seat.name === line.senderName))?.seat;
}

/** Which of the seats shown cannot answer now, said by name; empty where every one can. */
export function unableWords(t: Translate, seats: readonly GroupSeat[]): string {
  const names = shownSeats(seats).filter((seat) => !seat.out && seat.unable).map((seat) => seat.name);

  return names.length === 0 ? "" : t("room.status.talk_unable", { names: names.join(", ") });
}

/** The line under a seat's name, empty for another person of this server. */
export function seatNote(t: Translate, seat: GroupSeat): string {
  if (seat.out) return t("room.label.talk_removed");
  if (seat.unable) return t("room.label.talk_unable");

  if (isSupervisor(seat)) {
    if (seat.mine) return t("room.label.talk_own_supervisor");
    if (seat.owner) return t("room.label.talk_owners_supervisor", { name: seat.owner });

    return t("room.label.talk_supervisor");
  }

  if (seat.mine) return t("room.label.talk_me");
  if (seat.server !== undefined) return t("room.label.talk_far");

  return seat.guest ? t("room.label.talk_by_link") : "";
}

/** A seat's photo. Another server's seat wears its letter: a name or a number of that server's may match one of
 * this server's and show the wrong face. `faces` numbers the accounts whose photos the reader may see. */
export function seatFace(avatars: AvatarIndex, faces: ReadonlyMap<number, number>, seat: GroupSeat): AvatarProps {
  const here = seat.server === undefined;

  if (here && typeof seat.agentName === "string") return agentAvatar(avatars, seat.agentName, seat.name);

  const face = here && typeof seat.account === "number" ? (faces.get(seat.account) ?? null) : null;

  return avatarFor(avatars, "person", face, seat.name);
}
