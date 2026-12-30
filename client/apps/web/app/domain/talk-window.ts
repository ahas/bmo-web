import { shownSeats, unableWords } from "./group-talk-view";
import { stateFace } from "./live-stage";

import type { Talk } from "./talk-desk";
import type { Translate } from "#shared/wording";

export interface WindowFace {
  icon: string;
  moves: string;
  words: string;
}

/** What the small window says of the talk: its state, and in a talk of several who is heard. */
export function windowFace(t: Translate, talk: Talk): WindowFace {
  if (talk.kind === "solo") {
    const face = stateFace(talk.engine?.state ?? "off", talk.engine?.uneven ?? false, talk.engine?.unable ?? false);

    return { ...face, words: t(face.words) };
  }

  const state = talk.engine;

  if (state === null || state.stage === "off" || state.stage === "joining") return { ...stateFace("off", false), words: t("room.status.talk_joining") };
  if (state.stage === "reconnecting" || state.uneven) return { ...stateFace("listening", true), words: t("room.status.talk_reconnecting") };

  const speakers = shownSeats(state.talk?.seats ?? []).filter((seat) => state.speaking.has(seat.seat));

  if (speakers.length === 0) {
    const unable = unableWords(t, state.talk?.seats ?? []);

    if (unable !== "") return { ...stateFace("listening", false, true), words: unable };

    const face = stateFace("listening", false);

    return { ...face, words: t(face.words) };
  }

  return { ...stateFace("speaking", false), words: speakers.map((seat) => seat.name).join(", ") };
}
