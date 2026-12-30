<template>
  <!-- The persona and the voice a supervisor is given (docs/web.md, 「Agent management screen」, the agents tab): its
       own, or one its owner installed from the marketplace, or for a voice one they added, heard before it is chosen.
       They are saved with the dialog's one save. -->
  <SettingsGroup :title="$t('supervisor_choices.label.section')">
    <FailedRead v-if="failed" class="py-3" :message="$t('supervisor_choices.message.read_failed')" :reading="reading" @retry="void read()" />
    <ContentSkeleton v-else-if="view === null || draft === null" :rows="2" :label="$t('supervisor_choices.message.loading')">
      <SkeletonBar class="h-8 w-full rounded-md" />
    </ContentSkeleton>

    <div v-else class="flex flex-col gap-4 py-3">
      <UFormField :label="$t('supervisor_choices.label.persona')">
        <ChoiceSelect v-model="draft.persona" :items="personaItems" value-key="value" class="w-full" :disabled="busy" />
      </UFormField>
      <PersonaPictureSwitch v-if="offered !== null" v-model="wear" :src="offered" :disabled="busy" />
      <p v-if="pictureRefusal !== ''" role="alert" class="break-words text-sm text-error">{{ pictureRefusal }}</p>
      <!-- A persona is installed into the reader's own account, so only their own supervisor can take one here. -->
      <template v-if="props.owned">
        <UButton color="neutral" variant="outline" size="sm" class="-mt-2 self-end" icon="i-material-symbols-travel-explore" :label="$t('persona_picker.action.browse')" :disabled="busy" @click="picking = true" />
        <PersonaPicker v-model:open="picking" @picked="(picked: PersonaPick) => void take(picked)" />
      </template>

      <UFormField :label="$t('supervisor_choices.label.voice')" :description="speechLine">
        <div class="flex min-w-0 items-center gap-2">
          <ChoiceSelect v-model="draft.voice" :items="voiceItems" value-key="value" class="min-w-0 flex-1" :disabled="busy || view.speech !== 'answering'" />
          <IconButton
            v-if="heard !== null"
            :icon="player.current.value === heard ? 'i-material-symbols-stop-circle-outline' : 'i-material-symbols-play-circle-outline'"
            :label="player.current.value === heard ? $t('personal_voices.action.stop') : $t('personal_voices.action.listen')"
            :loading="player.loading.value === heard"
            @click="listen(heard)"
          />
        </div>
      </UFormField>

      <ul v-if="waiting.length > 0" class="flex min-w-0 flex-col gap-1 text-sm text-muted">
        <li v-for="one in waiting" :key="one.item" class="break-words">
          {{ previewText(one.title, locale) }} · {{ $t(STATE_WORDS[one.state]) }}
          <TranslatedText v-if="one.failure !== null" :text="one.failure" text-class="text-sm text-error" />
        </li>
      </ul>

      <p v-if="refusal !== ''" role="alert" class="break-words text-sm text-error">{{ refusal }}</p>
    </div>
  </SettingsGroup>
</template>

<script setup lang="ts">
import { useFormPart, useOpenedWith } from "bmo-ui/app/domain/form-save";

import { previewText } from "~/domain/app-catalogue";
import { refusalOf } from "~/domain/axes";
import { pictureReads } from "~/domain/picture-setting";
import { useSamplePlayer } from "~/domain/sample-player";
import { choiceChange, choiceDraft, voiceChoices, wearablePicture } from "~/domain/supervisor-choices";
import { appUrl } from "~/domain/urls";

import { engineVoiceName } from "#shared/personal-voices";

import type { SupervisorChoices, VoiceChoice } from "#shared/personal-voices";
import type { ChoiceDraft } from "~/domain/supervisor-choices";
import type { PersonaPick } from "~/domain/public-plugins";

interface Props {
  name: string;
  // Whether the supervisor is the reader's own, whose voices alone they can hear.
  owned: boolean;
}

const STATE_WORDS = { fetching: "personal_voices.status.fetching", failed: "personal_voices.status.failed" } as const;

const props = defineProps<Props>();
const { t, locale } = useI18n();

const view = ref<SupervisorChoices | null>(null);
const draft = ref<ChoiceDraft | null>(null);
const failed = ref(false);
const reading = ref(false);
const busy = ref(false);
const refusal = ref("");
const picking = ref(false);
// Whether the newly picked persona's picture is to be worn: off at each pick.
const wear = ref(false);
const pictureRefusal = ref("");
const { user } = useUserSession();
const player = useSamplePlayer((reason) => (refusal.value = reason));

const address = computed(() => `/api/supervisors/${encodeURIComponent(props.name)}/choices`);
const changes = useOpenedWith(() => draft.value, { ready: () => draft.value !== null });

const personaItems = computed(() => [
  { value: "", label: t("supervisor_choices.label.original_persona") },
  ...(view.value?.persona.installed ?? []).map((one) => ({ value: one.item, label: previewText(one.title, locale.value) }))
]);

const voiceItems = computed(() => {
  const voice = view.value?.voice;

  if (voice === undefined) return [];

  const original = voice.original === null || engineVoiceName(voice.original) ? t("supervisor_choices.label.original_voice") : t("supervisor_choices.label.original_voice_named", { name: voice.original });
  const choice = (one: SupervisorChoices["voice"]["installed"][number]) => ({
    value: one.item,
    label: one.state === "fetching" || one.state === "failed" ? `${previewText(one.title, locale.value)} · ${t(STATE_WORDS[one.state])}` : previewText(one.title, locale.value),
    disabled: one.state !== "ready"
  });
  const group = (label: string, held: SupervisorChoices["voice"]["installed"]) => (held.length === 0 ? [] : [[{ type: "label" as const, label: t(label) }, ...held.map(choice)]]);

  return [[{ value: "", label: original }], ...group("supervisor_choices.label.installed", voice.installed), ...group("supervisor_choices.label.own", voice.own)];
});

// The address of the newly picked persona's picture, where it has one and the photo is the reader's to set.
const offered = computed(() => {
  const item = draft.value?.persona ?? "";

  if (view.value === null || item === "" || item === (view.value.persona.chosen ?? "")) return null;
  if (!wearablePicture(props.name, user.value?.id ?? null) || view.value.persona.installed.find((one) => one.item === item)?.picture !== true) return null;

  return appUrl(`${picture.value}?item=${encodeURIComponent(item)}`);
});
const picture = computed(() => `/api/supervisors/${encodeURIComponent(props.name)}/persona-picture`);

watch(
  () => draft.value?.persona,
  () => {
    wear.value = false;
    pictureRefusal.value = "";
  }
);

// The persona is saved by now, so a picture that cannot be set is said and leaves it saved.
async function wearPicture(item: string): Promise<void> {
  try {
    await $fetch(picture.value, { method: "PUT", body: { item } });
    await refreshNuxtData(pictureReads("own-bmo"));
  } catch (error) {
    pictureRefusal.value = refusalOf(t, error).text;
  }
}

const chosen = computed(() => voiceChoices(view.value).find((one) => one.item === draft.value?.voice) ?? null);
// The voice chosen in the field, where the reader can hear it.
const heard = computed(() => (props.owned && chosen.value?.state === "ready" && engineVoiceName(chosen.value.voiceName) ? chosen.value.voiceName : null));
const waiting = computed(() => voiceChoices(view.value).filter((one): one is VoiceChoice & { state: "fetching" | "failed" } => one.state === "fetching" || one.state === "failed"));
const speechLine = computed(() => (view.value === null || view.value.speech === "answering" ? undefined : t(view.value.speech === "unfilled" ? "personal_voices.message.unfilled" : "personal_voices.message.unanswered")));

function listen(voiceName: string): void {
  refusal.value = "";
  void player.toggle(voiceName);
}

function hold(held: SupervisorChoices): void {
  view.value = held;
  draft.value = choiceDraft(held);
}

async function read(): Promise<void> {
  reading.value = true;

  try {
    hold(await $fetch<SupervisorChoices>(address.value));
    failed.value = false;
  } catch {
    failed.value = true;
  } finally {
    reading.value = false;
  }
}

// The list is read again for the new item; the form keeps what it holds unsaved.
async function take(picked: PersonaPick): Promise<void> {
  refusal.value = "";

  try {
    view.value = await $fetch<SupervisorChoices>(address.value);
    if (draft.value !== null) draft.value.persona = picked.item;
  } catch (error) {
    refusal.value = refusalOf(t, error).text;
  }
}

async function save(): Promise<boolean> {
  if (view.value === null || draft.value === null) return true;

  pictureRefusal.value = "";
  const change = choiceChange(draft.value, choiceDraft(view.value));

  if (Object.keys(change).length === 0) return true;

  busy.value = true;
  refusal.value = "";
  const worn = wear.value && offered.value !== null ? (change.persona ?? null) : null;

  try {
    hold(await $fetch<SupervisorChoices>(address.value, { method: "PUT", body: change }));
    if (worn !== null) await wearPicture(worn);

    if (pictureRefusal.value === "") return true;

    // A photo that could not be set keeps the dialog open over its words, the persona saved and nothing left to discard.
    await changes.take();

    return false;
  } catch (error) {
    refusal.value = refusalOf(t, error).text;

    return false;
  } finally {
    busy.value = false;
  }
}

useFormPart({
  dirty: changes,
  save,
  discard: () => {
    draft.value = view.value === null ? null : choiceDraft(view.value);
    refusal.value = "";
    pictureRefusal.value = "";
  }
});

defineExpose({ refused: computed(() => refusal.value !== "" || pictureRefusal.value !== "") });

onMounted(() => void read());
</script>
