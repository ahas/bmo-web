import { useTalkAsk } from "./talk-ask";
import { useTalkScreen } from "./talk-desk";

import type { TalkWaits } from "./live-sound";
import type { SoloTalkState, TalkStart } from "./talk-desk";
import type { Translate } from "#shared/wording";

// The room screen's side of the desk (docs/web.md, 「Live talk」): the talk standing in this room, and the one with one
// as the screen draws it.

const SILENT: SoloTalkState = {
  state: "off",
  opening: false,
  uneven: false,
  unable: false,
  road: "websocket",
  times: null,
  captions: { person: "", agent: "" },
  voices: { voices: new Map(), lines: new Map() },
  taps: null,
  speaker: null,
  volumeHint: false
};

// What a room adds to a talk it asks for.
type Asked = { kind: "solo"; waits: TalkWaits | undefined } | Pick<TalkStart<"group">, "kind" | "seating">;

export interface RoomScreenDeps {
  chatId: number;
  t: Translate;
  // Read as a talk is asked for.
  name: () => string;
  // The `sentAt` of the last message standing.
  since: () => number | null;
}

export function useRoomTalkScreen({ chatId, t, name, since }: RoomScreenDeps) {
  const { desk, here, standing } = useTalkScreen((talk) => talk.chatId === chatId);
  const ask = useTalkAsk(t);

  /** Asks the desk for a talk in this room, within the press where no other talk stands. */
  function begin(asked: Asked): void {
    ask(standing.value, () => desk.start({ ...asked, chatId, returnTo: `/rooms/${chatId}`, name: name(), since: since() }));
  }

  return { desk, here, begin };
}

export type RoomTalkScreen = ReturnType<typeof useRoomTalkScreen>;

export function useRoomLiveTalk({ desk, here, begin }: RoomTalkScreen, waits: () => TalkWaits | undefined) {
  const solo = computed(() => (here.value?.kind === "solo" ? here.value : null));
  // A talk whose engine has not reported yet is opening.
  const engine = computed<SoloTalkState>(() => solo.value?.engine ?? (solo.value === null ? SILENT : { ...SILENT, opening: true }));
  const full = computed({ get: () => solo.value?.full === true, set: (next: boolean) => desk.setFull(next) });

  function stop(): void {
    if (solo.value !== null) desk.end(true);
  }

  function toggle(): void {
    if (here.value !== null) return desk.end(true);

    const found = waits();

    // A copy: the room's own is a proxy, which cannot be copied to the desk.
    begin({ kind: "solo", waits: found && { silenceMs: found.silenceMs, patienceMs: found.patienceMs } });
  }

  const field = <K extends keyof SoloTalkState>(key: K) => computed(() => engine.value[key]);

  return {
    state: field("state"),
    opening: field("opening"),
    uneven: field("uneven"),
    unable: field("unable"),
    road: field("road"),
    times: field("times"),
    captions: field("captions"),
    voices: field("voices"),
    taps: field("taps"),
    speaker: field("speaker"),
    volumeHint: field("volumeHint"),
    full,
    toggle,
    stop,
    toggleSpeaker: () => desk.acts("solo")?.toggleSpeaker()
  };
}
