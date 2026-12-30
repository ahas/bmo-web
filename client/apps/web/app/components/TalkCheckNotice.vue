<template>
  <!-- What stands while it is not yet known whether a talk can be joined (docs/web.md, 「The talk of several」). -->
  <p v-if="stage === 'idle' || stage === 'checking'" class="flex items-center gap-2 text-sm text-muted" role="status">
    <UIcon name="i-material-symbols-progress-activity" class="size-5 shrink-0 animate-spin" aria-hidden="true" />
    {{ $t("room.message.talk_checking") }}
  </p>
  <div v-else-if="stage === 'unchecked'" class="flex flex-col gap-2" data-talk-unchecked>
    <UAlert color="warning" variant="subtle" :description="unchecked" />
    <UButton color="neutral" variant="soft" class="self-end" :label="$t('room.action.talk_check_again')" :loading="asking" @click="emit('check')" />
  </div>
</template>

<script setup lang="ts">
import type { TalkCheckStage } from "~/domain/talk-check";

defineProps<{ stage: TalkCheckStage; asking: boolean; unchecked: string }>();
const emit = defineEmits<{ check: [] }>();
</script>
