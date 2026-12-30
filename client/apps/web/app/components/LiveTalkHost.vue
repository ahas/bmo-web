<template>
  <!-- Carries the console's live talk outside its pages (docs/web.md, 「Live talk」): the small window is all it draws,
       while a talk stands with no screen of its own. -->
  <LiveTalkWindow v-if="host !== null && talk !== null && !attached" :talk="talk" :desk="host.desk" />
</template>

<script setup lang="ts">
import { useTalkHost } from "~/domain/talk-host";

const { t } = useI18n();

const host = useTalkHost(t);
const talk = computed(() => host?.view.value.talk ?? null);
const attached = computed(() => host?.view.value.attached ?? false);
</script>
