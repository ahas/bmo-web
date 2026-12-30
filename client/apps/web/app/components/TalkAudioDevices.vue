<template>
  <!-- The microphone and the speaker of the talk under way (docs/web.md, 「The talk of several」): the choice the
       settings keep, asked here without leaving the talk. -->
  <UPopover @update:open="(open: boolean) => open && void list()">
    <UTooltip :text="$t('room.action.talk_devices')">
      <UButton
        class="rounded-full"
        :size="props.size"
        icon="i-material-symbols-settings-voice-outline"
        color="neutral"
        variant="soft"
        :disabled="props.disabled"
        :aria-label="$t('room.action.talk_devices')"
      />
    </UTooltip>

    <template #content>
      <div class="flex w-72 max-w-[calc(100vw-2rem)] flex-col gap-3 p-4">
        <UFormField :label="$t('audio.label.input')">
          <ChoiceSelect v-model="input" :items="inputs" value-key="value" class="w-full" :aria-label="$t('audio.label.input')" @update:model-value="emit('change')" />
        </UFormField>
        <UFormField :label="$t('audio.label.output')" :description="choosable ? undefined : $t('audio.message.output_unsupported')">
          <ChoiceSelect v-model="output" :items="outputs" value-key="value" class="w-full" :disabled="!choosable" :aria-label="$t('audio.label.output')" @update:model-value="emit('change')" />
        </UFormField>
      </div>
    </template>
  </UPopover>
</template>

<script setup lang="ts">
import { useAudioDevices } from "~/domain/audio-devices";

const props = defineProps<{ size: "md" | "xl"; disabled: boolean }>();
const emit = defineEmits<{ change: [] }>();
const { t } = useI18n();
const { choosable, inputs, outputs, input, output, list } = useAudioDevices(t);
</script>
