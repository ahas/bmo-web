import { useIsland } from "bmo-ui/app/domain/island";
import { exactMessageIdOf } from "#shared/message-ids";

import { useBotEvents, useLivePicture } from "./events";
import { speakerChoosable, useAudioChoice, volumeHintWanted } from "./audio-devices";
import { leftWord, talkSocket } from "./live-link";
import { useLiveTalks } from "./live-talk-hold";
import { faultOf } from "./live-microphone";
import { lineFollower, LiveTalk, serviceFailureText, voiceFailureText } from "./live-talk";
import { openTalkDevice, talkRoad } from "./live-talk-device";
import { briefingSoundUrl } from "./player";
import { appUrl } from "./urls";

import type { MicrophoneFault } from "./live-microphone";
import type { Captions, LineFollower, LiveState, LiveTimes, SaidMessage, TalkFailure, TalkVoices } from "./live-talk";
import type { TalkTaps } from "./live-talk-device";
import type { TalkWaits } from "./live-sound";
import type { Translate } from "#shared/wording";
import type { BotEvent } from "#shared/types";

// The live talk of one room's screen, closed as the screen goes (docs/web.md, 「Live talk」).
export function useLiveTalk(chatId: number, t: Translate, waits: () => TalkWaits | undefined) {
  const state = ref<LiveState>("off");
  const opening = ref(false);
  const uneven = ref(false);
  const times = ref<LiveTimes | null>(null);
  const captions = ref<Captions>({ person: "", agent: "" });
  const voices = shallowRef<TalkVoices>({ voices: new Map(), lines: new Map() });
  const taps = shallowRef<TalkTaps | null>(null);
  const island = useIsland(t);
  const { choice, keep } = useAudioChoice();
  const choosable = ref(false);
  const volumeHint = ref(false);

  const unheard: Record<MicrophoneFault, () => string> = {
    denied: () => t("room.error.voice_denied"),
    absent: () => t("room.error.live_mic_absent"),
    busy: () => t("room.error.live_mic_busy"),
    shut: () => t("room.error.live_sound_shut"),
    silent: () => t("room.error.live_mic_silent"),
    failed: () => t("room.error.live_mic_failed")
  };
  const notice = `live-talk:${chatId}`;
  const road = talkRoad(chatId);
  // Follows what another device sounds, while this one's talk stands.
  let follow: LineFollower | null = null;
  let serverAheadMs = 0;
  const talk = new LiveTalk({
    async open(handlers) {
      // Not awaited: the microphone is asked for within the press, and so is the sound save on Android.
      void road.clockAhead().then((ahead) => (serverAheadMs = ahead));

      const opened = await openTalkDevice(handlers, appUrl("/live-talk/"), road.report, waits(), appUrl(`/api/rooms/${chatId}/waiting-sounds`));

      taps.value = opened.taps;
      follow = lineFollower(opened.follower, briefingSoundUrl, () => Date.now() + serverAheadMs);

      return opened;
    },
    socket(since, at, leaving) {
      const url = new URL(appUrl(`/api/rooms/${chatId}/live?since=${since}&at=${at}${leftWord(leaving)}`), location.href);

      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";

      return talkSocket(url.href);
    },
    soundUrl: briefingSoundUrl,
    lines: () => $fetch<BotEvent[]>(appUrl(`/api/rooms/${chatId}/live-lines`)),
    sounding: (briefingId) => follow?.own(briefingId),
    waits,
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
    changed: (next) => {
      state.value = next;

      if (next === "off") {
        times.value = null;
        taps.value = null;
        follow = null;
      }
    },
    timed: (next) => (times.value = next),
    caption: (next) => (captions.value = next),
    voiced: (next) => (voices.value = next),
    failed: (what, error, reason) => {
      console.warn("live talk:", error, reason ?? "");

      if (what === "open" || what === "mic") cannotListen(faultOf(error));
      else if (what === "voice") island.say({ key: `live-voice:${chatId}`, tone: "error", title: voiceFailureText(t, reason) });
      else {
        const sentence = serviceFailureText(t, what, reason) ?? t(reason === "unavailable" ? "room.error.live_unavailable" : "room.error.live_turn_failed");

        void island.fail(new Error(sentence), sentence);
      }
    }
  });

  function cannotListen(fault: MicrophoneFault): void {
    // The speaker switch stands only while talking, so a mode that could not listen would have no way off.
    if (fault !== "denied" && choice.value.speaker) keep({ speaker: false });

    island.say({
      key: notice,
      tone: "error",
      title: unheard[fault](),
      duration: null,
      actions: [{ label: t("room.action.live_reopen"), press: () => (state.value === "off" && !opening.value ? start() : undefined) }]
    });
  }

  // Only the newest start says when the opening is over: one it replaced settles later or earlier.
  let starts = 0;

  async function start(): Promise<void> {
    const mine = ++starts;

    island.settle(notice);
    opening.value = true;

    try {
      await talk.start();
    } finally {
      if (mine === starts) opening.value = false;
    }
  }

  function toggle(): void {
    if (state.value === "off" && !opening.value) {
      void start();
    } else {
      end();
    }
  }

  function end(): void {
    talk.stop();
    opening.value = false;
  }

  // Held from the press that opens the talk; a speaker switch closes and opens it in one tick, so the hold stays.
  const hold = import.meta.client ? useLiveTalks().hold(chatId, end) : null;

  watch(() => opening.value || state.value !== "off", (on) => (on ? hold?.on() : hold?.off()));

  // Opening the microphone fixes its echo cancellation, so a change while talking opens the talk again.
  function toggleSpeaker(): void {
    keep({ speaker: !choice.value.speaker });

    if (state.value === "off" && !opening.value) return;

    end();
    void start();
  }

  const { connected } = useBotEvents((event) => {
    if (event.type === "voice-briefing" && event.voice.chatId === chatId) talk.speech(event.phase, event.voice);
    else if (event.type === "voice-briefings-stopped") {
      talk.stopped(event.briefingIds);
      follow?.stop(event.briefingIds);
    } else if (event.type === "speech-unsaid" && event.chatId === chatId) talk.unsaid(exactMessageIdOf(event.messageId), event.code);
    else if (event.type === "speech-held" && event.chatId === chatId) talk.speechHeld(event.briefingId, exactMessageIdOf(event.messageId), event.held);
    else if (event.type === "live-voice" && event.chatId === chatId && state.value !== "off") follow?.heard(event.briefingId, event.phase, event.place);
  });

  useLivePicture((picture) => talk.thinks(picture.rounds.some((round) => round.chatId === chatId && round.thinking === true)));
  watch(connected, (on) => {
    if (!on) talk.lost();
  });

  onMounted(() => {
    choosable.value = speakerChoosable();
    volumeHint.value = volumeHintWanted();
  });
  onScopeDispose(() => {
    end();
    // The watcher may be gone by now.
    hold?.off();
    island.settle(notice);
  });

  const speaker = computed(() => (choosable.value ? choice.value.speaker : null));

  return { state, opening, uneven, speaker, volumeHint, toggleSpeaker, times, captions, voices, taps, toggle, stop: end, heard: (messages: SaidMessage[]) => talk.heard(messages) };
}
