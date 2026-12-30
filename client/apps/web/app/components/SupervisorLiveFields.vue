<template>
  <!-- A supervisor's live talk as a tab of its settings form (docs/web.md, 「Live talk」): whether it is on, which
       session answers it, the model, effort, thinking and advisor a separate one runs on (kept and shown off while the
       current session answers) and, for a separate one, whether the two sessions talk to each other; then what
       hears and says it and how long a pause ends what is said, and how far it joins into a talk of several. Each
       change waits for the form's one save. -->
  <section class="flex min-w-0 flex-col gap-3">
    <p v-if="failed" role="alert" class="text-sm text-error">{{ $t("agents.error.live_read_failed") }}</p>
    <ContentSkeleton v-else-if="draft === null" :rows="1" :label="$t('agents.status.live_loading')">
      <SkeletonBar class="h-8 w-full rounded-md" />
    </ContentSkeleton>
    <template v-else>
      <SettingsRow class="py-0!" :label="$t('agents.label.live_on')">
        <USwitch v-model="draft.liveOn" :disabled="busy" :aria-label="$t('agents.label.live_on')" />
      </SettingsRow>

      <UFormField :label="$t('agents.label.live_answer')" name="liveAnswer">
        <ChoiceSelect v-model="draft.liveAnswer" :items="answerItems" value-key="value" class="w-full" :disabled="busy" :aria-label="$t('agents.label.live_answer')" />
      </UFormField>

      <!-- What the separate session runs on. A value its model does not take keeps its control usable, so it can be
           set back: the agency judges all of them at once. -->
      <div class="flex min-w-0 flex-col gap-2" data-live-session>
        <p v-if="working" class="break-keep text-sm text-muted">{{ $t("agents.message.live_working_unused") }}</p>
        <RoadField v-model="roadShown" :line="SUPERVISOR_LINE" :whole="false" follows :follows-label="followsLabel" :refusal="roadRefusal" :disabled="off" :runs-as-owner="props.runsAsOwner" />

        <div class="grid min-w-0 items-start gap-2 sm:grid-cols-2">
          <UFormField :label="$t('agents.label.thinking')" name="liveThinking" :error="errorAt('liveThinking')" class="min-w-0">
            <ChoiceSelect v-model="thinkingShown" :items="thinkingItems" value-key="value" class="w-full" :disabled="off" :aria-label="$t('agents.label.thinking')" />
          </UFormField>

          <UFormField v-if="effortStands" :label="$t('agents.label.effort')" name="liveEffort" :error="errorAt('liveEffort')" :description="effortNote" class="min-w-0">
            <ChoiceSelect v-model="effortShown" :items="effortItems" value-key="value" class="w-full" :loading="models.reading" :disabled="off || effortIdle" :aria-label="$t('agents.label.effort')" />
          </UFormField>
          <!-- empty-line: it stands in the effort field's place to say why this model offers none. -->
          <p v-else-if="effortMissing" class="break-keep text-sm text-muted">{{ $t("agents.message.live_effort_none") }}</p>

          <UFormField v-if="advisorItems.length > 0" :label="$t('agents.label.advisor')" name="liveAdvisor" :error="errorAt('liveAdvisor')" :description="advisorNote" class="min-w-0">
            <ChoiceSelect v-model="advisorChosen" :items="advisorItems" value-key="value" class="w-full min-w-0" :loading="models.reading" :disabled="off" :aria-label="$t('agents.label.advisor')" />
          </UFormField>
        </div>
        <!-- empty-line: it stands in the advisor field's place to say which providers take one. -->
        <p v-if="advisorItems.length === 0 && elsewhere !== ''" class="break-keep text-sm text-muted">{{ elsewhere }}</p>
        <p v-if="models.failure !== null" role="alert" class="break-words text-sm text-error">{{ models.failure }}</p>
      </div>

      <UFormField v-if="!working" :description="$t('agents.message.live_exchange_hint')">
        <SettingsRow class="py-0!" :label="$t('agents.label.live_exchange')">
          <USwitch v-model="draft.liveExchange" :disabled="busy" :aria-label="$t('agents.label.live_exchange')" />
        </SettingsRow>
      </UFormField>

      <UFormField v-for="side in SIDES" :key="side.field" :label="$t(SPEECH_KIND_WORDS[side.kind])" :name="side.field" :description="sentTo(draft[side.field])">
        <ChoiceSelect v-model="draft[side.field]" :items="serviceItems(side.kind, draft[side.field])" value-key="value" class="w-full" :disabled="busy" :loading="servicesStatus === 'pending'" :aria-label="$t(SPEECH_KIND_WORDS[side.kind])" />
      </UFormField>
      <p v-if="servicesStatus === 'error'" role="alert" class="text-sm text-error">{{ $t("speech.error.read_failed") }}</p>

      <UFormField v-for="wait in waits" :key="wait.field" :label="$t(wait.label)" :name="wait.field" :description="wait.line">
        <UInputNumber v-model="draft[wait.field]" :step="0.1" :step-snapping="false" :min="wait.min" :max="wait.max" :placeholder="wait.fallback" class="w-32" :disabled="busy" :aria-label="$t(wait.label)" />
      </UFormField>

      <UFormField :label="$t('agents.label.live_forwardness')" name="liveForwardness" :description="$t('agents.message.live_forwardness_hint')">
        <ChoiceSelect v-model="draft.liveForwardness" :items="forwardnessItems" value-key="value" class="w-full" :disabled="busy" :aria-label="$t('agents.label.live_forwardness')" />
      </UFormField>

      <p v-if="formRefusal !== undefined" role="alert" class="break-words text-sm text-error">{{ formRefusal }}</p>
    </template>
  </section>
</template>

<script setup lang="ts">
import { FORWARDNESS_WORDS } from "~/domain/group-talk-view";
import { failureText } from "bmo-ui/app/domain/errors";

import { ADVISOR_NONE, advisorChoices, advisorElsewhere, advisorPicked, advisorShown, emptyRoad, liveEffortChoices, markedDefault, refusalOf, refusedAt, SUPERVISOR_LINE, useProviderModels, useProviders } from "~/domain/axes";
import { sameValue } from "~/domain/form-values";
import { SPEECH_KIND_WORDS } from "~/domain/speech-services";
import { useSupervisorSettingsDraft } from "~/domain/supervisor-settings-draft";

import { LIVE_FORWARDNESS } from "#shared/axes";

import type { LiveAnswer, LiveForwardness, LiveRoad, RoadView, SupervisorSettingsView } from "#shared/axes";
import type { SpeechKind, SpeechProvider, SpeechService } from "#shared/speech-services";

// `road` is the supervisor's own in use, which a talk naming no model follows.
const props = defineProps<{ name: string; runsAsOwner: boolean; road: RoadView | null }>();

const { t } = useI18n();

interface Draft {
  liveOn: boolean;
  liveAnswer: LiveAnswer;
  liveRoad: LiveRoad | null;
  liveExchange: boolean;
  // Null for the default.
  liveEffort: string | null;
  liveThinking: boolean | null;
  liveAdvisor: string | null;
  // A registration's number, DEFAULT for none chosen.
  liveHearing: number;
  liveVoice: number;
  // Seconds; none for the default.
  liveSilenceMs: number | null | undefined;
  livePatienceMs: number | null | undefined;
  liveForwardness: LiveForwardness;
}

const DEFAULT = 0;
// The choice that names no effort, where the model takes no level and one is still saved.
const NO_EFFORT = ":none";

const SIDES = [
  { field: "liveHearing", kind: "hearing" },
  { field: "liveVoice", kind: "speech" }
] as const;

const WAITS = [
  { field: "liveSilenceMs", label: "agents.label.live_silence", line: "agents.message.live_silence_hint" },
  { field: "livePatienceMs", label: "agents.label.live_patience", line: "agents.message.live_patience_hint" }
] as const;

const FIELDS = ["liveOn", "liveAnswer", "liveRoad", "liveExchange", "liveEffort", "liveThinking", "liveAdvisor", "liveHearing", "liveVoice", "liveSilenceMs", "livePatienceMs", "liveForwardness"] as const;

function draftOf(view: SupervisorSettingsView): Draft {
  return {
    liveOn: view.liveOn,
    liveAnswer: view.liveAnswer,
    liveRoad: view.liveRoad,
    liveExchange: view.liveExchange,
    liveEffort: view.liveEffort,
    liveThinking: view.liveThinking,
    liveAdvisor: view.liveAdvisor,
    liveHearing: view.liveHearing ?? DEFAULT,
    liveVoice: view.liveVoice ?? DEFAULT,
    liveSilenceMs: view.liveSilenceMs === null ? null : view.liveSilenceMs / 1000,
    livePatienceMs: view.livePatienceMs === null ? null : view.livePatienceMs / 1000,
    liveForwardness: view.liveForwardness
  };
}

// A field as the agency holds it: null is its default.
function held(draft: Draft, field: (typeof FIELDS)[number]): unknown {
  if (field === "liveHearing" || field === "liveVoice") return draft[field] === DEFAULT ? null : draft[field];
  if (field === "liveSilenceMs" || field === "livePatienceMs") {
    const typed = draft[field];

    return typed === null || typed === undefined ? null : Math.round(typed * 1000);
  }

  return draft[field];
}

const answerItems = computed(() => [
  { label: markedDefault(t, t("agents.label.live_answer_separate"), true), value: "separate" as const },
  { label: t("agents.label.live_answer_working"), value: "working" as const }
]);

const forwardnessItems = computed(() =>
  LIVE_FORWARDNESS.map((value) => ({ label: markedDefault(t, t(FORWARDNESS_WORDS[value]), value === "asked"), value }))
);

const followsLabel = computed(() => markedDefault(t, t("agents.label.live_road_supervisor"), true));

// The talk session's road as the road field reads and writes it: none where it follows the supervisor's model.
const roadShown = computed<RoadView>({
  get: () => ({ ...emptyRoad(), ...draft.value?.liveRoad }),
  set: (road) => {
    const now = draft.value;

    if (now === null) return;

    const picked = road.provider === "" ? null : { provider: road.provider, model: road.model };

    if (sameValue(picked, now.liveRoad)) return;

    // Another model starts on the defaults, and what was refused of the one before says nothing of it.
    refusal.value = null;
    now.liveRoad = picked;
    now.liveEffort = null;
    now.liveAdvisor = null;
  }
});

const { held: view, draft, failed, busy, refusal } = useSupervisorSettingsDraft<Draft, { field: string | null; text: string }>(() => props.name, {
  draftOf,
  changeOf: (now, opened) => Object.fromEntries(FIELDS.filter((field) => !sameValue(held(now, field), held(opened, field))).map((field) => [field, held(now, field)])),
  refusalOf: (failure) => refusalOf(t, failure)
});

const working = computed(() => draft.value?.liveAnswer === "working");
const off = computed(() => busy.value || working.value);

// The model the separate session would take: its own, else the supervisor's.
const talkRoad = computed(() => draft.value?.liveRoad ?? { provider: props.road?.provider ?? "", model: props.road?.model ?? "" });
const { data: roadProviders } = useProviders();
const talkProvider = computed(() => roadProviders.value?.find((one) => one.name === talkRoad.value.provider));
const catalogues = useProviderModels();
const models = computed(() => catalogues.stateOf(talkRoad.value.provider).value);

watch(() => talkRoad.value.provider, (name) => {
  if (name !== "") void catalogues.read(name, (error) => failureText(error, t("agents.error.provider_models_read_failed")));
}, { immediate: true });

const unused = () => t("agents.message.live_value_unused");

// Whether a saved value, left as it was, is not what the agency says the next session takes on this model.
function notTaken(field: "liveEffort" | "liveAdvisor"): boolean {
  const saved = view.value;
  const taken = saved?.liveTaken ?? null;

  if (saved === null || taken === null || draft.value === null || saved[field] === null || draft.value[field] !== saved[field]) return false;
  if (!sameValue(draft.value.liveRoad, saved.liveRoad)) return false;
  if (taken.provider !== talkRoad.value.provider || taken.model !== talkRoad.value.model) return false;

  return (field === "liveEffort" ? taken.effort : taken.advisor) !== saved[field];
}

const thinkingItems = computed(() => [
  { label: t("agents.label.switch_on"), value: "on" },
  { label: markedDefault(t, t("agents.label.switch_off"), true), value: "off" }
]);

const thinkingShown = computed({
  get: () => (draft.value?.liveThinking === true ? "on" : "off"),
  set: (value: string) => {
    if (draft.value !== null) draft.value.liveThinking = value === "on" ? true : null;
  }
});

// The lowest level the model takes is the default, saved as none.
const levels = computed(() => liveEffortChoices(talkProvider.value, models.value.view, talkRoad.value.model));
const effortSaved = computed(() => draft.value?.liveEffort ?? null);
const effortTaken = computed(() => effortSaved.value === null || levels.value.includes(effortSaved.value));
const effortMissing = computed(() => models.value.view !== null && levels.value.length === 0 && effortSaved.value === null);
const effortStands = computed(() => levels.value.length > 0 || effortSaved.value !== null || models.value.reading);
const effortItems = computed(() => [
  ...(levels.value.length > 0
    ? levels.value.map((level, at) => ({ label: markedDefault(t, level, at === 0), value: level }))
    : [{ label: t("agents.label.live_effort_unset"), value: NO_EFFORT }]),
  ...(effortSaved.value === null || levels.value.includes(effortSaved.value) ? [] : [{ label: effortSaved.value, value: effortSaved.value, disabled: true }])
]);

const effortShown = computed({
  get: () => effortSaved.value ?? levels.value[0],
  set: (value: string | undefined) => {
    if (draft.value !== null) draft.value.liveEffort = value === NO_EFFORT || value === levels.value[0] ? null : (value ?? null);
  }
});

const thinkingStopsEffort = computed(() => draft.value?.liveThinking !== true && talkProvider.value?.effortWithoutThinking === false);
const effortIdle = computed(() => thinkingStopsEffort.value && effortTaken.value);
const effortNote = computed(() => {
  if (notTaken("liveEffort")) return unused();

  return thinkingStopsEffort.value ? t("agents.message.live_effort_needs_thinking") : undefined;
});

const advisorSaved = computed(() => draft.value?.liveAdvisor ?? null);
const refusesAdvisor = computed(() => talkProvider.value !== undefined && !talkProvider.value.takesAdvisor);
const elsewhere = computed(() => (refusesAdvisor.value ? advisorElsewhere(t, roadProviders.value) : ""));
const advisorItems = computed(() => {
  if (!refusesAdvisor.value) return advisorChoices(t, talkProvider.value, models.value.view, advisorSaved.value);
  if (advisorSaved.value === null) return [];

  return [[{ label: markedDefault(t, t("agents.label.switch_off"), true), value: ADVISOR_NONE }, { label: advisorSaved.value, value: advisorSaved.value, disabled: true }]];
});

const advisorChosen = computed({
  get: () => advisorShown(advisorSaved.value),
  set: (value: string) => {
    if (draft.value !== null) draft.value.liveAdvisor = advisorPicked(value);
  }
});

const advisorNote = computed(() => {
  if (elsewhere.value !== "") return elsewhere.value;

  return notTaken("liveAdvisor") || (refusesAdvisor.value && advisorSaved.value !== null) ? unused() : undefined;
});

// A refusal stands under the field it names where one is shown, else at the tab's foot.
const shownFields = computed(() => [
  "liveRoad",
  "liveThinking",
  ...(effortStands.value ? ["liveEffort"] : []),
  ...(advisorItems.value.length > 0 ? ["liveAdvisor"] : [])
]);
const errorAt = (field: string) => refusedAt(refusal.value, shownFields.value, field);
const formRefusal = computed(() => refusedAt(refusal.value, shownFields.value, "form"));
// The road field names no `liveRoad` of its own, so that refusal stands under its model, else its provider.
const roadRefusal = computed(() => {
  const text = errorAt("liveRoad");

  return text === undefined ? null : { field: draft.value?.liveRoad === null ? "provider" : "model", text };
});

// What the supervisor's owner may use, and the providers' names.
const { data: services, status: servicesStatus } = useFetch<SpeechService[]>(() => `/api/supervisors/${encodeURIComponent(props.name)}/speech-services`, { lazy: true, server: false });
const { data: providers } = useFetch<SpeechProvider[]>("/api/speech-services/providers", { lazy: true, server: false });

// The default first; a chosen one the read list no longer holds stays, said to be deleted.
function serviceItems(kind: SpeechKind, chosen: number) {
  const offered = (services.value ?? []).filter((one) => one.kind === kind).map((one) => ({ value: one.id, label: one.label }));
  const listed = chosen === DEFAULT || offered.some((one) => one.value === chosen);
  const gone = listed ? [] : [{ value: chosen, label: servicesStatus.value === "success" ? t("speech.label.deleted") : String(chosen) }];

  return [{ value: DEFAULT, label: t("speech.label.use_default") }, ...offered, ...gone];
}

function sentTo(chosen: number): string | undefined {
  const service = services.value?.find((one) => one.id === chosen);

  if (service === undefined) return undefined;

  const provider = providers.value?.find((one) => one.key === service.provider)?.name ?? service.provider;

  return t(service.kind === "hearing" ? "speech.message.hearing_to" : "speech.message.voice_to", { provider });
}

// Each wait with its range and default in seconds, none where the agency sends no range.
const waits = computed(() =>
  WAITS.flatMap((wait) => {
    const range = view.value?.liveWaits?.[wait.field];

    if (range === undefined) return [];

    const said = { min: range.min / 1000, max: range.max / 1000, fallback: String(range.default / 1000) };

    return [{ ...wait, ...said, line: t(wait.line, said) }];
  })
);

defineExpose({ refused: computed(() => refusal.value !== null) });
</script>
