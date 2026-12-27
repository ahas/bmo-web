<template>
  <!-- The voices the reader added (docs/web.md, 「Settings」, the voice section): what an agent of theirs may be made to
       speak in, each with whether it is fetched yet and why not, heard, shared to the marketplace and deleted. -->
  <div class="flex flex-col gap-6">
    <ContentSkeleton v-if="held === null && failure === ''" :rows="1" list-class="flex flex-col" :label="$t('personal_voices.status.loading')">
      <div class="flex items-center gap-4 py-3">
        <div class="flex grow flex-col">
          <SkeletonLine width="w-24" />
          <SkeletonLine width="w-40" />
        </div>
        <SkeletonBar class="h-8 w-8 shrink-0 rounded-md" />
      </div>
    </ContentSkeleton>
    <FailedRead v-else-if="held === null" :message="failure" :reading="reading" @retry="void read()" />
    <FailedRead v-else-if="held.speech === 'unanswered'" :message="$t('personal_voices.message.unanswered')" :reading="reading" @retry="void read()" />
    <EmptyState v-else-if="held.speech === 'unfilled'" :text="$t('personal_voices.message.unfilled')" />
    <SettingsGroup v-else :title="$t('personal_voices.title.group')">
      <template #aside>
        <IconButton size="sm" icon="i-material-symbols-add" :label="$t('personal_voices.title.add')" :disabled="dropping !== ''" @click="adding = true" />
      </template>

      <SettingsList :rows="held.voices" :columns="columns" :row-key="(one: PersonalVoice) => one.name" :fields="fields" :empty="$t('personal_voices.message.none')" :loading-label="$t('personal_voices.status.loading')">
        <template #title="{ row }"><span class="break-words">{{ titleOf(row) }}</span></template>
        <template #sub="{ row }">
          <span class="block">{{ languageOf(row.speaks) }} · {{ row.source }} · {{ $t(STATE_WORDS[row.state]) }}</span>
          <TranslatedText v-if="row.failure !== null" :text="row.failure" text-class="text-sm text-error" />
        </template>
        <template #name-cell="{ row }">
          <span class="flex min-w-0 flex-col">
            <span class="break-words">{{ titleOf(row.original) }}</span>
            <TranslatedText v-if="row.original.failure !== null" :text="row.original.failure" text-class="text-sm text-error" />
          </span>
        </template>
        <template #speaks-cell="{ row }"><span>{{ languageOf(row.original.speaks) }}</span></template>
        <template #source-cell="{ row }"><span class="break-words">{{ row.original.source }}</span></template>
        <template #state-cell="{ row }">
          <HintTip :text="$t(STATE_WORDS[row.original.state])" class="inline-flex">
            <UIcon :name="STATE_ICONS[row.original.state]" class="size-5" :class="STATE_CLASSES[row.original.state]" role="img" :aria-label="$t(STATE_WORDS[row.original.state])" />
          </HintTip>
        </template>
        <template #actions="{ row }">
          <IconButton
            v-if="row.state === 'ready' && engineVoiceName(row.voiceName)"
            size="sm"
            :icon="player.current.value === row.voiceName ? 'i-material-symbols-stop-circle-outline' : 'i-material-symbols-play-circle-outline'"
            :label="player.current.value === row.voiceName ? $t('personal_voices.action.stop') : $t('personal_voices.action.listen')"
            :loading="player.loading.value === row.voiceName"
            @click="listen(row.voiceName)"
          />
          <IconButton v-if="row.state === 'ready'" size="sm" icon="i-material-symbols-share-outline" :label="$t('app_catalogue.action.share')" :disabled="dropping !== ''" @click="sharing = row" />
          <IconButton size="sm" icon="i-material-symbols-delete-outline" color="error" :label="$t('common.action.delete')" :loading="dropping === row.name" :disabled="dropping !== ''" @click="void remove(row)" />
        </template>
      </SettingsList>
    </SettingsGroup>

    <p v-if="refusal !== ''" role="alert" class="break-words text-sm text-error">{{ refusal }}</p>
    <p v-if="sharedNote !== ''" role="status" class="text-sm text-muted">{{ sharedNote }}</p>

    <OwnVoiceDialog v-model:open="adding" :taken="held?.voices.map((voice) => voice.name) ?? []" @saved="void read()" />

    <CatalogueShareDialog
      v-if="sharing !== null"
      :open="true"
      :preselect="{ kind: 'voice', name: sharing.name }"
      @update:open="(standing: boolean) => (standing ? undefined : (sharing = null))"
      @shared="(shared) => (sharedNote = $t('app_catalogue.message.shared', { app: shared.title }))"
    />
  </div>
</template>

<script setup lang="ts">
import { failureText } from "bmo-ui/app/domain/errors";

import { previewText } from "~/domain/app-catalogue";
import { useConfirm } from "~/domain/confirm";
import { useSamplePlayer } from "~/domain/sample-player";

import { engineVoiceName } from "#shared/personal-voices";

import type { SearchField } from "bmo-ui/shared/search";
import type { SettingsColumn } from "~/domain/settings-columns";
import type { PersonalVoice, PersonalVoices, VoiceState } from "#shared/personal-voices";

// How long before a voice still being fetched is read again.
const FETCH_POLL_MS = 3000;

const STATE_WORDS: Readonly<Record<VoiceState, string>> = {
  fetching: "personal_voices.status.fetching",
  ready: "personal_voices.status.ready",
  failed: "personal_voices.status.failed"
};
const STATE_ICONS: Readonly<Record<VoiceState, string>> = {
  fetching: "i-material-symbols-progress-activity",
  ready: "i-material-symbols-check-circle-outline",
  failed: "i-material-symbols-error-outline"
};
const STATE_CLASSES: Readonly<Record<VoiceState, string>> = { fetching: "animate-spin text-muted", ready: "text-success", failed: "text-error" };

const { t, locale } = useI18n();
const confirm = useConfirm();

const held = ref<PersonalVoices | null>(null);
const failure = ref("");
const reading = ref(false);
const refusal = ref("");
// The name of the voice being deleted.
const dropping = ref("");
const adding = ref(false);
const sharing = ref<PersonalVoice | null>(null);
const sharedNote = ref("");
const player = useSamplePlayer((reason) => (refusal.value = reason));

const titleOf = (voice: PersonalVoice) => previewText(voice.title, locale.value);
const languageOf = (tag: string) => new Intl.DisplayNames([locale.value], { type: "language" }).of(tag) ?? tag;

let poll: ReturnType<typeof setTimeout> | undefined;
let gone = false;

async function read(): Promise<void> {
  clearTimeout(poll);
  reading.value = true;

  try {
    held.value = await $fetch<PersonalVoices>("/api/account/personal-voices");
    failure.value = "";
  } catch (error) {
    failure.value = failureText(error, t("app_catalogue.error.voices_unread"));
  } finally {
    reading.value = false;
  }

  if (!gone && held.value?.voices.some((voice) => voice.state === "fetching")) poll = setTimeout(() => void read(), FETCH_POLL_MS);
}

function listen(voiceName: string): void {
  refusal.value = "";
  void player.toggle(voiceName);
}

async function remove(voice: PersonalVoice): Promise<void> {
  const asked = { title: t("personal_voices.message.delete_ask"), item: titleOf(voice), effect: t("personal_voices.message.delete_effect"), confirm: t("common.action.delete") };

  if (!(await confirm(asked))) return;

  dropping.value = voice.name;
  refusal.value = "";
  player.stop();

  try {
    await $fetch(`/api/account/personal-voices/${voice.name}`, { method: "DELETE" });
  } catch (error) {
    refusal.value = failureText(error, t("personal_voices.error.delete_failed"));
  } finally {
    await read();
    dropping.value = "";
  }
}

onMounted(() => void read());
onBeforeUnmount(() => {
  gone = true;
  clearTimeout(poll);
});

const columns = computed<SettingsColumn<PersonalVoice>[]>(() => [
  { id: "name", header: t("common.label.name"), ceiling: 260 },
  { id: "speaks", header: t("personal_voices.label.speaks"), ceiling: 120, fold: 1 },
  { id: "source", header: t("personal_voices.label.source"), ceiling: 220, fold: 2 },
  { id: "state", header: t("personal_voices.label.state"), ceiling: 80 }
]);
const fields = (voice: PersonalVoice): SearchField[] => [titleOf(voice), voice.source].map((text) => ({ label: "", text, shown: true }));
</script>
