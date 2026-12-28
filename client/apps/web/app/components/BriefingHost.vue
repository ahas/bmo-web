<template>
  <!-- A phone app's side of the voice briefings (docs/phone-app.md): nothing is drawn. -->
</template>

<script setup lang="ts">
import { briefingState, briefingSwitchesState, BRIEFING_TRIAL_KEY, liveTalkingState } from "~/domain/briefing";
import { BriefingHost, hostChannel } from "~/domain/briefing-host";
import { useBotEvents } from "~/domain/events";
import { followPageSound } from "~/domain/page-sound";
import { speechRecording } from "~/domain/speech-recording";
import { voiceChipSounding } from "~/domain/voice-chip-player";

import type { BriefingSwitches } from "#shared/types";

const host = hostChannel()!;
const router = useRouter();
const { user } = useUserSession();
const reader = user.value?.id ?? null;
const talking = liveTalkingState();
const shown = briefingState();
const switches = briefingSwitchesState();
// The voice service's player keeps the mute under this state; an account with no player has it read here.
const muted = useState<boolean>("bmo-briefing-muted", () => false);
const pageSounds = ref(false);

muted.value = localStorage.getItem("bmo-web.briefing-muted") === "1";

const bridge = new BriefingHost({
  post: (text) => host.postMessage(text),
  talking: () => talking.value,
  muted: () => muted.value,
  shown: { key: () => shown.value?.key ?? null, write: (next) => (shown.value = next) },
  open: (to) => void router.push(to),
  base: useRuntimeConfig().app.baseURL,
  origin: location.origin,
  now: Date.now
});

// Taken before `hello` goes out, since the app answers on what the page first posts to it.
host.onmessage = (event) => bridge.receive(event.data);

function tell(read: BriefingSwitches): void {
  const autoplay = read.on && read.autoplay;

  bridge.hello({ user: reader, muted: muted.value, autoplay, devicesOffAt: read.devicesOffAt });
  bridge.autoplay(autoplay, read.devicesOffAt);
}

async function readSwitches(): Promise<void> {
  try {
    tell(await $fetch<BriefingSwitches>("/api/voice-briefing"));
  } catch (error) {
    // Read again as the page is shown or its stream opens again.
    console.warn("briefing host: the switches could not be read:", error);
  }
}

const { connected } = useBotEvents((event) => {
  if (event.type === "voice-briefing") bridge.briefing(event.phase, event.voice, reader);
  else if (event.type === "voice-briefings-stopped") bridge.silence(event.stoppedRoom, event.at);
});

watch(connected, (on) => {
  if (on) void readSwitches();
});
watch(switches, (set) => {
  if (set !== null) tell(set);
});
watch(() => talking.value || speechRecording.value, (on) => bridge.hush(on), { immediate: true });
watch(
  () => pageSounds.value || voiceChipSounding.value || (shown.value?.key === BRIEFING_TRIAL_KEY && shown.value.phase === "playing"),
  (on) => bridge.hold(on),
  { immediate: true }
);
watch(muted, (on) => bridge.mute(on));
// The voice service's player clears the state as its trial voice ends.
watch(() => shown.value?.key ?? null, (key, before) => {
  if (key === null && before === BRIEFING_TRIAL_KEY) bridge.restore();
});

const seen = (): void => {
  if (document.visibilityState === "visible") void readSwitches();
};
let unfollow: (() => void) | null = null;

onMounted(() => {
  document.addEventListener("visibilitychange", seen);
  unfollow = followPageSound((on) => (pageSounds.value = on));
  void readSwitches();
});

onScopeDispose(() => {
  document.removeEventListener("visibilitychange", seen);
  unfollow?.();
  host.onmessage = null;
  bridge.stop();
});
</script>
