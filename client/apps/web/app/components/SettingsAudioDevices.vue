<template>
  <!-- This browser's microphone, speaker and input sensitivity (docs/web.md, 「Settings」, the voice section), with a
       test that shows how likely the chosen microphone's sound is speech against where a voice begins. -->
  <SettingsGroup>
    <SettingsRow :label="$t('audio.label.input')">
      <ChoiceSelect v-model="input" :items="inputs" value-key="value" class="w-60 max-w-full" :aria-label="$t('audio.label.input')" />
    </SettingsRow>
    <SettingsRow :label="$t('audio.label.output')" :description="choosable ? undefined : $t('audio.message.output_unsupported')">
      <ChoiceSelect v-model="output" :items="outputs" value-key="value" class="w-60 max-w-full" :disabled="!choosable" :aria-label="$t('audio.label.output')" />
    </SettingsRow>
    <div class="flex flex-col pb-3">
      <SettingsRow :label="$t('audio.label.sensitivity')">
        <UButton
          color="neutral"
          variant="subtle"
          :icon="testing === 'on' ? 'i-material-symbols-stop-outline' : 'i-material-symbols-mic-outline'"
          :label="testing === 'on' ? $t('audio.action.stop') : $t('audio.action.test')"
          :loading="testing === 'opening'"
          :disabled="testing === 'opening'"
          @click="testing === 'on' ? stopTest() : startTest()"
        />
      </SettingsRow>
      <div class="flex flex-col gap-3">
        <USlider v-model="sensitivity" :min="0" :max="100" :aria-label="$t('audio.label.sensitivity')" />
        <div
          class="relative h-2 overflow-hidden rounded-full bg-accented"
          role="meter"
          :aria-label="$t('audio.label.level')"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-valuenow="Math.round(level * 100)"
        >
          <div class="h-full bg-primary" :style="{ width: `${level * 100}%` }" />
          <div class="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-inverted" :style="{ left: `${thresholdsOf(choice.sensitivity).begin * 100}%` }" />
        </div>
      </div>
      <p v-if="failure !== ''" role="alert" class="pt-2 text-sm text-error">{{ failure }}</p>
    </div>
  </SettingsGroup>
</template>

<script setup lang="ts">
import { failureText } from "bmo-ui/app/domain/errors";

import { testMicrophone, thresholdsOf, useAudioDevices } from "~/domain/audio-devices";
import { appUrl } from "~/domain/urls";

const { t } = useI18n();
const { choice, keep, choosable, inputs, outputs, input, output, list } = useAudioDevices(t);
const testing = ref<"" | "opening" | "on">("");
const level = ref(0);
const failure = ref("");
let closeTest: (() => void) | null = null;
// Counts the tests ended, so one whose microphone opens after its end is closed at once.
let ended = 0;

const sensitivity = computed({ get: () => choice.value.sensitivity, set: (chosen: number) => keep({ sensitivity: chosen }) });

function stopTest(): void {
  ended += 1;
  closeTest?.();
  closeTest = null;
  testing.value = "";
  level.value = 0;
}

async function startTest(): Promise<void> {
  testing.value = "opening";
  failure.value = "";
  const asked = ended;

  try {
    const close = await testMicrophone(choice.value.input, appUrl("/live-talk/"), (speech) => (level.value = speech));

    if (asked !== ended) {
      close();
    } else {
      closeTest = close;
      testing.value = "on";
    }

    await list();
  } catch (error) {
    testing.value = "";
    failure.value = failureText(error, t("audio.error.microphone"));
  }
}

// A test listens to the microphone that was chosen as it began.
watch(input, stopTest);

onBeforeUnmount(stopTest);
</script>
