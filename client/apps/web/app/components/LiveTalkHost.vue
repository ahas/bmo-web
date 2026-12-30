<template>
  <!-- Carries the console's live talk outside its pages (docs/web.md, 「Live talk」): the small window is all it draws,
       while a talk stands with no screen of its own. -->
  <!-- In the page's body, over sheets and drawers: the app's root is an isolated stacking context. It comes and goes
       with no press on it, so it only fades. -->
  <Teleport to="body">
    <Transition
      enter-active-class="transition-opacity duration-(--bmo-motion-quick) ease-(--bmo-ease-enter) motion-reduce:transition-none"
      leave-active-class="transition-opacity duration-(--bmo-motion-quick) ease-(--bmo-ease-exit) motion-reduce:transition-none"
      enter-from-class="opacity-0"
      leave-to-class="opacity-0"
    >
      <LiveTalkWindow v-if="host !== null && shown !== null" :talk="shown" :desk="host.desk" />
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import type { Talk } from "~/domain/talk-desk";
import { useTalkHost } from "~/domain/talk-host";

const { t } = useI18n();

const host = useTalkHost(t);
const shown = shallowRef<Talk | null>(null);

// Read after the screens have drawn, so a talk whose own screen attaches as it starts never shows the window.
watch(
  () => (host?.view.value.attached === false ? host.view.value.talk : null),
  (talk) => (shown.value = talk),
  { immediate: true, flush: "post" }
);
</script>
