<template>
  <!-- Why the link page did not send a person to their own server, and what to do about it (docs/web.md, 「The talk of
       several」). -->
  <div class="flex flex-col gap-2" data-own-server-outcome>
    <UAlert color="warning" variant="subtle" :description="$t(WORDS[found.state])" />
    <UButton v-if="found.state === 'unreached'" color="neutral" variant="soft" class="self-end" :label="$t('room.action.talk_anyway')" @click="emit('anyway', found.base)" />
  </div>
</template>

<script setup lang="ts">
import type { OwnServer } from "~/domain/own-server";

defineProps<{ found: Exclude<OwnServer, { state: "ready" }> }>();
const emit = defineEmits<{ anyway: [base: string] }>();

const WORDS = {
  invalid: "room.error.talk_server_address",
  old: "room.error.talk_server_old",
  off: "room.error.talk_server_off",
  down: "room.error.talk_server_down",
  unreached: "room.error.talk_server_unreached"
} as const;
</script>
