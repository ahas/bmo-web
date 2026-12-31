import { useIsland } from "bmo-ui/app/domain/island";
import { NAMED_MESSAGES_AT_ONCE, PAGING } from "#shared/config";
import { exactMessageIdOf } from "#shared/message-ids";

import { useBotEvents, useLivePicture, useLiveRefresh } from "./events";
import { speakerChoosable, useAudioChoice, volumeHintWanted } from "./audio-devices";
import { leftWord, talkSocket } from "./live-link";
import { useLiveTalks } from "./live-talk-hold";
import { faultOf } from "./live-microphone";
import { lineFollower, LiveTalk, serviceFailureText, voiceFailureText } from "./live-talk";
import { openTalkDevice, talkRoad } from "./live-talk-device";
import { briefingSoundUrl } from "./player";
import { mergedSaid } from "./talk-desk";
import { appUrl } from "./urls";

import type { MicrophoneFault } from "./live-microphone";
import type { Captions, LineFollower, LiveState, LiveTimes, SaidMessage, TalkFailure, TalkVoices } from "./live-talk";
import type { TalkTaps } from "./live-talk-device";
import type { TalkWaits } from "./live-sound";
import type { TalkHold } from "./live-talk-hold";
import type { TalkEngine, TalkReport, TalkStart } from "./talk-desk";
import type { SoundRoad } from "#shared/live-talk";
import type { Translate } from "#shared/wording";
import type { BotEvent, ExactMessageId, LiveSnapshot, MessagePage } from "#shared/types";
import type { Ref, ShallowRef } from "vue";

// The room last talked in. Kept while off, so that what was just said there is still saved to it.
interface Room {
  chatId: number;
  talk: LiveTalk;
  asked: TalkStart<"solo">;
  said: SaidMessage[];
  // Follows what another device sounds, while this one's talk stands.
  follow: LineFollower | null;
}

// What a room's talk tells the engine that holds it.
interface TalkScreen {
  t: Translate;
  island: ReturnType<typeof useIsland>;
  state: Ref<LiveState>;
  uneven: Ref<boolean>;
  soundRoad: Ref<SoundRoad>;
  times: ShallowRef<LiveTimes | null>;
  captions: ShallowRef<Captions>;
  voices: ShallowRef<TalkVoices>;
  taps: ShallowRef<TalkTaps | null>;
  cannotListen: (mine: Room, fault: MicrophoneFault) => void;
}

const noticeOf = (chatId: number): string => `live-talk:${chatId}`;

function unheardBy(t: Translate, fault: MicrophoneFault): string {
  const sentences: Record<MicrophoneFault, () => string> = {
    denied: () => t("room.error.voice_denied"),
    absent: () => t("room.error.live_mic_absent"),
    busy: () => t("room.error.live_mic_busy"),
    shut: () => t("room.error.live_sound_shut"),
    silent: () => t("room.error.live_mic_silent"),
    failed: () => t("room.error.live_mic_failed")
  };

  return sentences[fault]();
}

function roomOf(asked: TalkStart<"solo">, chatId: number, screen: TalkScreen): Room {
  const { t, island, state, uneven, soundRoad, times, captions, voices, taps, cannotListen } = screen;
  const road = talkRoad(chatId);
  let serverAheadMs = 0;
  const talk = new LiveTalk({
    async open(handlers) {
      // Not awaited: the microphone is asked for within the press, and so is the sound save on Android.
      void road.clockAhead().then((ahead) => (serverAheadMs = ahead));

      const opened = await openTalkDevice(handlers, appUrl("/live-talk/"), road.report, mine.asked.waits, appUrl(`/api/rooms/${chatId}/waiting-sounds`));

      taps.value = opened.taps;
      mine.follow = lineFollower(opened.follower, briefingSoundUrl, () => Date.now() + serverAheadMs);

      return opened;
    },
    socket(since, at, leaving) {
      const url = new URL(appUrl(`/api/rooms/${chatId}/live?since=${since}&at=${at}${leftWord(leaving)}`), location.href);

      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";

      return talkSocket(url.href);
    },
    soundUrl: briefingSoundUrl,
    lines: () => $fetch<BotEvent[]>(appUrl(`/api/rooms/${chatId}/live-lines`)),
    sounding: (briefingId) => mine.follow?.own(briefingId),
    waits: () => mine.asked.waits,
    now: Date.now,
    random: Math.random,
    after: (ms, run) => {
      const timer = setTimeout(run, ms);

      return () => clearTimeout(timer);
    },
    every: (ms, run) => {
      const timer = setInterval(run, ms);

      return () => clearInterval(timer);
    },
    page: () => ({ hidden: document.hidden, offline: !navigator.onLine }),
    uneven: (on) => (uneven.value = on),
    road: (next) => (soundRoad.value = next),
    changed: (next) => {
      state.value = next;

      if (next === "off") {
        times.value = null;
        taps.value = null;
        mine.follow = null;
      }
    },
    timed: (next) => (times.value = next),
    caption: (next) => (captions.value = next),
    voiced: (next) => (voices.value = next),
    failed: (what, error, reason) => {
      console.warn("live talk:", error, reason ?? "");

      if (what === "open" || what === "mic") cannotListen(mine, faultOf(error));
      else if (what === "voice") island.say({ key: `live-voice:${chatId}`, tone: "error", title: voiceFailureText(t, reason) });
      else {
        const sentence = serviceFailureText(t, what, reason) ?? t(reason === "replaced" ? "room.error.live_replaced" : reason === "unavailable" ? "room.error.live_unavailable" : "room.error.live_turn_failed");

        void island.fail(new Error(sentence), sentence);
      }
    }
  });
  const mine: Room = { chatId, talk, asked, said: [], follow: null };

  return mine;
}

// What the receiver's picture says of the room's talk, told to the talk and to its screens.
function pictured(mine: Room, picture: LiveSnapshot | null, unable: Ref<boolean>): void {
  unable.value = picture?.unable?.some((one) => one.chatId === mine.chatId) === true;
  mine.talk.cannotAnswer(unable.value);
  mine.talk.thinks(picture?.rounds.some((round) => round.chatId === mine.chatId && round.thinking === true) === true);
}

// The console's engine of the talk with one, its room handed in as each talk starts (docs/web.md, 「Live talk」).
// `restart` asks the desk for a talk again, where none stands.
export function useLiveTalk(t: Translate, restart: (talk: TalkStart<"solo">) => void): TalkEngine<"solo"> {
  const state = ref<LiveState>("off");
  const opening = ref(false);
  const uneven = ref(false);
  const unable = ref(false);
  const soundRoad = ref<SoundRoad>("websocket");
  // Shallow: what is reported may be read in a framed page, which cannot read this window's proxies as its own.
  const times = shallowRef<LiveTimes | null>(null);
  const captions = shallowRef<Captions>({ person: "", agent: "" });
  const voices = shallowRef<TalkVoices>({ voices: new Map(), lines: new Map() });
  const taps = shallowRef<TalkTaps | null>(null);
  const island = useIsland(t);
  const { choice, keep } = useAudioChoice();
  const choosable = ref(false);
  const volumeHint = ref(false);
  const speaker = computed(() => (choosable.value ? choice.value.speaker : null));

  let room: Room | null = null;
  let report: TalkReport<"solo"> | null = null;
  let hold: { chatId: number; handle: TalkHold } | null = null;
  let picture: LiveSnapshot | null = null;

  const talking = (): boolean => opening.value || state.value !== "off";

  const screen: TalkScreen = { t, island, state, uneven, soundRoad, times, captions, voices, taps, cannotListen };

  function cannotListen(mine: Room, fault: MicrophoneFault): void {
    // The speaker switch stands only while talking, so a mode that could not listen would have no way off.
    if (fault !== "denied" && choice.value.speaker) keep({ speaker: false });

    island.say({
      key: noticeOf(mine.chatId),
      tone: "error",
      title: unheardBy(t, fault),
      duration: null,
      actions: [{ label: t("room.action.live_reopen"), press: () => restart(mine.asked) }]
    });
  }

  // Only the newest start says when the opening is over: one it replaced settles later or earlier.
  let starts = 0;

  async function open(mine: Room): Promise<void> {
    const current = ++starts;

    island.settle(noticeOf(mine.chatId));
    opening.value = true;

    try {
      await mine.talk.start();
    } finally {
      if (current === starts) opening.value = false;
    }
  }

  function end(): void {
    room?.talk.stop();
    opening.value = false;
  }

  function release(): void {
    hold?.handle.off();
    hold = null;
  }

  // One read at a time, so that an older one never lands over a newer.
  let reading = Promise.resolve();

  function read(mine: Room, query: Record<string, string | number>): void {
    reading = reading.then(async () => {
      if (room !== mine) return;

      try {
        const page = await $fetch<MessagePage>(appUrl(`/api/rooms/${mine.chatId}/messages`), { query });

        if (room !== mine) return;

        mine.said = mergedSaid(mine.said, page.messages);
        mine.talk.heard(mine.said);
      } catch (error) {
        console.warn("live talk: the room's messages were not read:", error);
      }
    });
  }

  const readEnd = (mine: Room): void => read(mine, { limit: PAGING.defaultSize });

  // Held from the press that opens the talk, so it is asked for here and not by a watcher.
  function start(asked: TalkStart<"solo">, next: TalkReport<"solo">): void {
    const chatId = asked.chatId!;
    const mine = room?.chatId === chatId ? room : roomOf(asked, chatId, screen);

    mine.asked = asked;
    room = mine;
    report = next;

    if (hold?.chatId !== chatId) {
      release();
      hold = { chatId, handle: useLiveTalks().hold(chatId, end) };
    }

    hold.handle.on();
    pictured(mine, picture, unable);
    void open(mine);
    readEnd(mine);
    next.state(snapshot());
  }

  const snapshot = () => ({
    state: state.value,
    opening: opening.value,
    uneven: uneven.value,
    unable: unable.value,
    road: soundRoad.value,
    times: times.value,
    captions: captions.value,
    voices: voices.value,
    taps: taps.value,
    speaker: speaker.value,
    volumeHint: volumeHint.value
  });

  watch(snapshot, (next) => report?.state(next));

  // A speaker switch closes and opens the talk in one tick, which this never sees as over.
  watch(talking, (on) => {
    if (on) return;

    release();
    report?.over();
  });

  // Opening the microphone fixes its echo cancellation, so a change while talking opens the talk again.
  function toggleSpeaker(): void {
    keep({ speaker: !choice.value.speaker });

    if (!talking() || room === null) return;

    end();
    void open(room);
  }

  const { connected } = useBotEvents((event) => {
    if (room === null) return;

    const { chatId, talk, follow } = room;

    if (event.type === "voice-briefing" && event.voice.chatId === chatId) talk.speech(event.phase, event.voice);
    else if (event.type === "voice-briefings-stopped") {
      talk.stopped(event.briefingIds);
      follow?.stop(event.briefingIds);
    } else if (event.type === "speech-unsaid" && event.chatId === chatId) talk.unsaid(exactMessageIdOf(event.messageId), event.code);
    else if (event.type === "speech-held" && event.chatId === chatId) talk.speechHeld(event.briefingId, exactMessageIdOf(event.messageId), event.held);
    else if (event.type === "live-voice" && event.chatId === chatId && state.value !== "off") follow?.heard(event.briefingId, event.phase, event.place);
  });

  // The room's page may be away, so the talk reads what is said and taken back itself.
  useLiveRefresh(
    (cause, events) => {
      const mine = room;

      if (mine === null || !talking()) return;
      if (cause !== "event") readEnd(mine);

      const told = events.flatMap((event): ExactMessageId[] => ((event.type === "message" || event.type === "message-changed") && event.messageId != null ? [event.messageId] : []));

      for (let from = 0; from < told.length; from += NAMED_MESSAGES_AT_ONCE) read(mine, { at: told.slice(from, from + NAMED_MESSAGES_AT_ONCE).join(",") });
    },
    { on: ["message", "message-changed"], where: (event) => event.chatId === room?.chatId }
  );

  useLivePicture((next) => {
    picture = next;
    if (room !== null) pictured(room, picture, unable);
  });
  watch(connected, (on) => {
    if (on) return;

    picture = null;
    unable.value = false;
    room?.talk.lost();
  });

  onMounted(() => {
    choosable.value = speakerChoosable();
    volumeHint.value = volumeHintWanted();
  });
  onScopeDispose(() => {
    end();
    // The watcher may be gone by now.
    release();
    if (room !== null) island.settle(noticeOf(room.chatId));
  });

  return { start, end, acts: { toggleSpeaker } };
}
