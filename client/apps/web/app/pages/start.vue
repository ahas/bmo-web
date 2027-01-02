<template>
  <!-- The start guide (docs/web.md, 「The start guide」): what a person sets before their BMO can answer them, a step at
       a time, the flow and its steps the console's server's, the progress kept there as each step is passed. Like the
       join page, it stands on no shell: one card, the whole width on a phone. -->
  <div class="relative flex overflow-y-auto bg-default p-4 text-default" :style="{ top: 'var(--bmo-screen-top)', height: 'var(--bmo-screen)' }">
    <UCard class="m-auto w-full max-w-lg">
      <template #header>
        <div class="flex flex-col gap-2">
          <div class="flex items-center gap-2">
            <h1 class="min-w-0 flex-1 break-keep text-xl font-semibold text-highlighted">{{ title }}</h1>
            <IconButton v-if="guide !== null && guide.flow !== null && guide.leavable" icon="i-material-symbols-close" :label="$t('guide.action.close')" :disabled="busy" @click="void leave()" />
          </div>
          <div v-if="step !== null && guide !== null" class="flex items-center gap-3">
            <UProgress :model-value="progress.share" size="sm" class="min-w-0 flex-1" :aria-label="$t('guide.title.page')" />
            <span class="shrink-0 text-sm tabular-nums text-muted">{{ $t("guide.label.progress", { at: progress.at.toLocaleString(), of: progress.of.toLocaleString(), share: progress.share.toLocaleString() }) }}</span>
          </div>
        </div>
      </template>

      <div v-if="guide === null && failure === ''" aria-busy="true">
        <ContentSkeleton :rows="3" :label="$t('guide.status.loading')">
          <SkeletonLine width="w-2/3" />
        </ContentSkeleton>
      </div>

      <div v-else-if="guide === null" class="flex flex-col items-end gap-3">
        <UAlert class="w-full" color="error" variant="subtle" :description="failure" />
        <UButton color="neutral" variant="subtle" icon="i-material-symbols-refresh" :label="$t('common.action.refresh')" @click="void read()" />
      </div>

      <div v-else-if="step !== null" class="flex flex-col gap-4">
        <p class="whitespace-pre-line break-keep text-sm text-toned">{{ line }}</p>

        <URadioGroup
          v-if="step === 'provider' && guide.roads.length > 0"
          v-model="chosen"
          :items="roadItems"
          value-key="value"
          variant="card"
          class="w-full"
        />
        <UAlert v-else-if="step === 'provider'" color="neutral" variant="subtle" :description="$t('guide.message.no_roads')" />

        <GuideConnect v-else-if="step === 'connect' && road !== null" :key="road.road" v-model:done="stepDone" v-model:dirty="connectDirty" :flow="guide.flow ?? 'member'" :road="road" @registered="(name: string) => void registered(name)" />
        <GuideTest v-else-if="step === 'test' && road !== null" :key="tested.road + (tested.model ?? '')" v-model:done="stepDone" :road="tested.road" :model="tested.model" />
        <GuideMachine v-else-if="step === 'machine'" v-model:done="stepDone" />
        <template v-else-if="making && draft !== null">
          <GuideSupervisorName v-if="step === 'supervisor-name'" v-model:name="draft.name" v-model:holding="pictureHeld" :registration="registration" :face="face" @pictured="pictured" />
          <GuideSupervisorModel v-else-if="step === 'supervisor-model'" v-model:provider="draft.provider" v-model:model="draft.model" :answering="guide.answering" @connect="void connectOther()" />
          <GuideSupervisorPersona v-else v-model:persona="draft.persona" v-model:text="draft.personaText" v-model:wear="wearPicture" :picture="personaPicture" :title="draft.personaTitle" :keep="keepDraft" @picked="takePersona" />
          <div v-if="modelsUnread !== '' && draft.model === '' && step !== 'supervisor-model'" class="flex flex-col items-end gap-2">
            <UAlert class="w-full" color="error" variant="subtle" :description="modelsUnread" />
            <UButton color="neutral" variant="subtle" icon="i-material-symbols-refresh" :label="$t('common.action.retry')" :loading="filling" @click="void fillDraft(guide)" />
          </div>
          <GuideGreeting :draft="draft" :face="face" :ready="complete" :keep="keepDraft" />
        </template>
        <ContentSkeleton v-else-if="making" :rows="3" :label="$t('guide.status.loading')">
          <SkeletonLine width="w-2/3" />
        </ContentSkeleton>
        <GuideDefaultModel v-else-if="step === 'model'" ref="committer" v-model:done="stepDone" />
        <GuideCompany v-else-if="step === 'company'" ref="committer" v-model:done="stepDone" />
        <GuideTalk v-else-if="step === 'talk'" ref="talk" v-model:room="room" :preparing="guide.supervisorMissing" />

        <p v-if="failure !== ''" role="alert" class="break-words text-sm text-error">{{ failure }}</p>
      </div>

      <template v-if="guide !== null && step !== null" #footer>
        <div class="flex flex-wrap items-center justify-end gap-2">
          <UButton v-if="previous !== null" color="neutral" variant="ghost" :label="$t('guide.action.back')" :disabled="busy" @click="void back()" />

          <template v-if="step === 'supply' && guide.need === 'optional'">
            <UButton color="neutral" variant="subtle" :label="$t('guide.action.later')" :loading="busy" @click="void putOff()" />
            <UButton :label="$t('guide.action.now')" :loading="busy" @click="void takeUp()" />
          </template>
          <template v-else-if="step === 'talk'">
            <template v-if="room !== null && room !== undefined">
              <UButton color="neutral" variant="subtle" :label="$t('guide.action.open_room')" :loading="busy" @click="void finish(false)" />
              <UButton :label="$t('guide.action.send')" :loading="busy" :disabled="!sayable" @click="void finish(true)" />
            </template>
            <UButton v-else :label="$t('guide.action.done')" :loading="busy" :disabled="room === undefined" @click="void finish(false)" />
          </template>
          <template v-else-if="making">
            <UButton v-if="step === 'supervisor-name'" color="neutral" variant="subtle" :label="$t('guide.action.make_default')" :disabled="busy || !complete" @click="void makeWithDefaults()" />
            <UButton v-if="step === 'supervisor-persona'" :label="$t('guide.action.make')" :loading="busy" :disabled="!complete || !forward" @click="void make()" />
            <UButton v-else :label="$t('guide.action.next')" :loading="busy" :disabled="!forward" @click="void next()" />
          </template>
          <template v-else>
            <UButton v-if="laterHere" color="neutral" variant="subtle" :label="$t('guide.action.later')" :disabled="busy" @click="void putOff()" />
            <UButton :label="$t('guide.action.next')" :loading="busy" :disabled="!forward" @click="void next()" />
          </template>
        </div>
      </template>
    </UCard>
  </div>
</template>

<script setup lang="ts">
import { failureText } from "bmo-ui/app/domain/errors";

import { useConfirm } from "~/domain/confirm";
import { draftComplete, filledDraft, personaChosen } from "~/domain/first-supervisor";
import { guideOpensAgain } from "~/domain/guide";
import { pictureReads } from "~/domain/picture-setting";
import { roadLabel } from "~/domain/supply";
import { appUrl } from "~/domain/urls";
import { useVisibleShell } from "~/domain/overlay";

import { REGISTRY_ROAD, guideProgress, stepBeside } from "#shared/guide";

import type { PersonaPick } from "~/domain/public-plugins";
import type { DefaultAnswererView, ProviderModelsView } from "#shared/axes";
import type { GuideDraft, GuideRoad, GuideStep, GuideView } from "#shared/guide";

definePageMeta({ layout: false, everyLogin: true });

useVisibleShell();

const { t } = useI18n();
const guide = ref<GuideView | null>(null);
const step = ref<GuideStep | null>(null);
const failure = ref("");
const busy = ref(false);
// Whether what the open step asks is done, as its own part says.
const stepDone = ref(false);
// The road chosen on the provider step, before it is kept.
const chosen = ref<string | undefined>(undefined);
// The room the last step opens: undefined while it is read, null where none stands.
const room = ref<number | null | undefined>(undefined);
// Whether the connect step holds something typed that leaving it would throw away.
const connectDirty = ref(false);
const confirm = useConfirm();
const committer = ref<{ commit: () => Promise<boolean> } | null>(null);
const talk = ref<{ say: () => Promise<boolean>; sayable: boolean } | null>(null);

// The choices of the supervisor still to be made, held here as they are typed and kept as a step is left.
const draft = ref<GuideDraft | null>(null);
// Why the models of the draft's provider could not be read, and whether the choices are being filled in now.
const modelsUnread = ref("");
const filling = ref(false);
const registration = ref<string | null>(null);
const pictureHeld = ref(false);
// The picture saved in this visit: the receiver answers an agent's picture only once the agent is registered.
const picture = ref<string | null>(null);
// The marketplace persona picked in this visit, and whether its picture is to be worn: held here alone.
const picked = ref<PersonaPick | null>(null);
const wearPicture = ref(false);
const personaPicture = computed(() => {
  const address = picked.value !== null && picked.value.item === draft.value?.personaItem ? picked.value.picture : null;

  return address === null || address.startsWith("data:") ? address : appUrl(address);
});
const making = computed(() => step.value === "supervisor-name" || step.value === "supervisor-model" || step.value === "supervisor-persona");
const complete = computed(() => guide.value !== null && draftComplete(draft.value, guide.value.answering));
const face = computed(() => ({ alt: draft.value?.name.trim() ?? "", ...(picture.value === null ? {} : { src: picture.value }) }));

function pictured(file: File | null): void {
  if (picture.value !== null) URL.revokeObjectURL(picture.value);
  picture.value = file === null ? null : URL.createObjectURL(file);
}

onBeforeUnmount(() => pictured(null));

async function fillDraft(view: GuideView): Promise<void> {
  filling.value = true;
  try {
    registration.value ??= (await $fetch<DefaultAnswererView>("/api/default-answerer")).supervisor;

    const held = draft.value ?? view.draft;

    if (draftComplete(held, view.answering)) {
      draft.value = held;

      return;
    }

    const filled = await filledDraft(held, { name: t("guide.label.default_supervisor"), answering: view.answering, road: view.road }, async (provider) =>
      (await $fetch<ProviderModelsView>(`/api/provider-models/${encodeURIComponent(provider)}`)).models.map((one) => one.id)
    );

    draft.value = filled.draft;
    modelsUnread.value = filled.unread === null ? "" : failureText(filled.unread.why, t("guide.error.models_unread"));
  } catch (error) {
    failure.value = failureText(error, t("guide.error.read_failed"));
  } finally {
    filling.value = false;
  }
}

// What a change of the progress carries of the choices while a making step is open.
function draftBody(): { draft?: GuideDraft } {
  return making.value && draft.value !== null ? { draft: draft.value } : {};
}

async function keepDraft(): Promise<boolean> {
  return await change(draftBody());
}

function takePersona(taken: PersonaPick): void {
  picked.value = taken;
  wearPicture.value = false;
  if (draft.value !== null) draft.value = { ...draft.value, persona: "marketplace", personaItem: taken.item, personaTitle: taken.title };
}

async function connectOther(): Promise<void> {
  await change({ step: "provider", ...draftBody() });
}

async function make(): Promise<void> {
  if (!(await mayLeaveStep()) || !(await keepDraft())) return;

  busy.value = true;
  failure.value = "";
  const worn = wearPicture.value && draft.value?.persona === "marketplace" && personaPicture.value !== null ? draft.value.personaItem : null;
  const name = registration.value;

  try {
    stood(await $fetch<GuideView>("/api/me/guide/supervisor", { method: "POST" }));
    if (worn !== null && name !== null) await wearPersonaPicture(name, worn);
    await guideOpensAgain();
  } catch (error) {
    failure.value = failureText(error, t("guide.error.failed"));
  } finally {
    busy.value = false;
  }
}

// The supervisor is registered by now, so a picture that cannot be set is said and the guide goes on.
async function wearPersonaPicture(name: string, item: string): Promise<void> {
  try {
    await $fetch(`/api/supervisors/${encodeURIComponent(name)}/persona-picture`, { method: "PUT", body: { item } });
    await refreshNuxtData(pictureReads("agent"));
  } catch (error) {
    failure.value = failureText(error, t("guide.error.picture_failed"));
  }
}

// The name standing, a model that answers and no persona: the way of a reader in a hurry.
async function makeWithDefaults(): Promise<void> {
  if (draft.value !== null) draft.value = { ...draft.value, persona: "none", personaText: "", personaItem: "", personaTitle: "" };
  await make();
}

const flowName = computed(() => guide.value?.flow ?? "member");
const progress = computed(() => (guide.value === null || step.value === null ? { at: 0, of: 0, share: 0 } : guideProgress(guide.value.steps, step.value)));
const previous = computed(() => (guide.value === null || step.value === null ? null : stepBeside(guide.value.steps, step.value, -1)));
const sayable = computed(() => talk.value?.sayable === true);

// The road kept, or a local AI's registration standing as `registered::<name>` so its test names it.
const keptRoad = computed(() => guide.value?.road ?? null);
const road = computed<GuideRoad | null>(() => {
  const name = (keptRoad.value ?? "").split("::")[0];

  return guide.value?.roads.find((one) => one.road === name) ?? null;
});
const tested = computed(() => {
  const [name = "", model] = (keptRoad.value ?? "").split("::");

  return { road: name, model: name === REGISTRY_ROAD ? (model ?? null) : null };
});

// Each step's title and its one line, the provider step titled as the platform's supply for the administrator.
const TITLES: Record<GuideStep, string> = {
  welcome: "guide.title.welcome",
  supply: "guide.title.supply",
  provider: "guide.title.provider",
  connect: "guide.title.connect",
  test: "guide.title.test",
  "supervisor-name": "guide.title.supervisor_name",
  "supervisor-model": "guide.title.supervisor_model",
  "supervisor-persona": "guide.title.supervisor_persona",
  machine: "guide.title.machine",
  model: "guide.title.model",
  company: "guide.title.company",
  talk: "guide.title.talk"
};

// The one line of the steps whose line is the same in every flow and for every choice.
const LINES: Record<Exclude<GuideStep, "supply" | "provider" | "connect">, string> = {
  welcome: "guide.message.step_welcome",
  test: "guide.message.step_test",
  "supervisor-name": "guide.message.step_supervisor_name",
  "supervisor-model": "guide.message.step_supervisor_model",
  "supervisor-persona": "guide.message.step_supervisor_persona",
  machine: "guide.message.step_machine",
  model: "guide.message.step_model",
  company: "guide.message.step_company",
  talk: "guide.message.step_talk"
};

const title = computed(() => {
  if (step.value === null) return t("guide.title.page");
  if (step.value === "provider" && flowName.value === "platform") return t("guide.title.platform");

  return t(TITLES[step.value]);
});

const line = computed(() => {
  switch (step.value) {
    case "supply":
      return t(guide.value?.need === "required" ? "guide.message.step_supply_required" : "guide.message.step_supply_optional");
    case "provider":
      return t(flowName.value === "platform" ? "guide.message.step_platform" : "guide.message.step_provider");
    case "connect":
      if (road.value?.kind === "local") return t(flowName.value === "platform" ? "guide.message.step_connect_local" : "guide.message.step_connect_local_member");

      return t(road.value?.kind === "login" ? "guide.message.step_connect_login" : "guide.message.step_connect_key");
    case null:
      return "";
    default:
      return t(LINES[step.value]);
  }
});

// A road's name and its line: Claude by where it signs in, a key by its provider, a local AI by its address's kind.
const roadItems = computed(() =>
  (guide.value?.roads ?? []).map((one) => {
    if (one.kind === "login") {
      return { value: one.road, label: t("supply.label.road_claude"), description: t(flowName.value === "platform" ? "guide.label.road_login_platform" : "guide.label.road_login_member") };
    }
    if (one.kind === "local") {
      return { value: one.road, label: t("guide.label.road_local"), description: t(flowName.value === "platform" ? "guide.label.road_local_line" : "guide.label.road_local_member_line") };
    }

    return { value: one.road, label: t("guide.label.road_key", { provider: roadLabel(t, one.road) }), description: t("guide.label.road_key_line") };
  })
);

// Whether the way forward opens: a choice made on the provider step, the work of the steps that do one done, and every other step
// open as it stands.
const forward = computed(() => {
  switch (step.value) {
    case "provider":
      return chosen.value !== undefined;
    case "connect":
    case "test":
    case "machine":
    case "model":
    case "company":
      return stepDone.value;
    case "supervisor-name":
      return draft.value !== null && draft.value.name.trim() !== "";
    case "supervisor-model":
      return draft.value !== null && draft.value.provider !== "" && draft.value.model !== "";
    case "supervisor-persona":
      return draft.value !== null && personaChosen(draft.value);
    default:
      return true;
  }
});

// Where an optional supply or a machine may be put off from: the test of an optional supply, and the machine.
const laterHere = computed(() => (step.value === "test" && guide.value?.need === "optional") || step.value === "machine");

// Whether the last step is being finished, which leads on by itself.
let finishing = false;

function stood(view: GuideView): void {
  // A guide finished leads on from its last step, which stays as it stood until the next page opens.
  if (finishing) return;

  guide.value = view;
  step.value = view.step;
  stepDone.value = false;
  connectDirty.value = false;
  if (making.value) void fillDraft(view);
  // A reader with no flow, the administrator on a platform that works among them, has nothing here.
  if (view.flow === null) void navigateTo("/");
}

async function read(): Promise<void> {
  failure.value = "";
  try {
    stood(await $fetch<GuideView>("/api/me/guide"));
    chosen.value = (guide.value?.road ?? "").split("::")[0] || undefined;
  } catch (error) {
    failure.value = failureText(error, t("guide.error.read_failed"));
  }
}

async function change(body: Record<string, unknown>): Promise<boolean> {
  busy.value = true;
  failure.value = "";
  try {
    stood(await $fetch<GuideView>("/api/me/guide", { method: "PUT", body }));

    return true;
  } catch (error) {
    failure.value = failureText(error, t("guide.error.failed"));

    return false;
  } finally {
    busy.value = false;
  }
}

async function go(to: GuideStep): Promise<void> {
  await change({ step: to, ...draftBody() });
}

// The step after the open one: its own write first where it holds one, the road kept as it is chosen, and a test passed
// asking the gate again, since a member whose own supply was required may now go anywhere.
async function next(): Promise<void> {
  if (guide.value === null || step.value === null) return;
  if (making.value && !(await mayLeaveStep())) return;

  if (committer.value !== null && (step.value === "model" || step.value === "company")) {
    busy.value = true;
    const went = await committer.value.commit();

    busy.value = false;
    if (!went) return;
  }

  if (step.value === "test") await guideOpensAgain();

  const after = stepBeside(guide.value.steps, step.value, 1);

  if (after === null) return;

  if (step.value === "provider") {
    const keep = chosen.value === keptRoad.value?.split("::")[0] ? keptRoad.value : (chosen.value ?? null);

    await change({ step: after, road: keep });

    return;
  }

  await go(after);
}

// The supply put off: the steps that set it up stand as none, and the guide goes on past them.
async function putOff(): Promise<void> {
  if (step.value === "machine") {
    const after = guide.value === null ? null : stepBeside(guide.value.steps, "machine", 1);

    if (after !== null) await go(after);

    return;
  }

  await change({ supplyLater: true, step: "machine" });
}

async function takeUp(): Promise<void> {
  await change({ supplyLater: false, step: "provider" });
}

// A local AI registered stands as the road kept, so its test names its registration.
async function registered(name: string): Promise<void> {
  await change({ road: name, step: "connect" });
  stepDone.value = true;
}

// The last step: the words said where the reader asked, the guide finished, and their room opened, or home where none
// stands.
async function finish(saying: boolean): Promise<void> {
  if (saying && talk.value !== null && !(await talk.value.say())) return;

  // Where the guide leads once finished, read before the finished guide stands, which opens at its first step again.
  const to = room.value === null || room.value === undefined ? "/" : `/rooms/${room.value}`;

  finishing = true;
  if (!(await change({ finish: true }))) {
    finishing = false;

    return;
  }

  // The gate is asked again before the guide is left, so it leads nowhere back to a guide finished.
  await guideOpensAgain();
  await navigateTo(to);
}

// Leaving the connect step with something typed, or a picture picked and not saved, asks first, as a form closing with a
// change does.
async function mayLeaveStep(): Promise<boolean> {
  const unsaved = (step.value === "connect" && connectDirty.value) || (step.value === "supervisor-name" && pictureHeld.value);

  if (!unsaved) return true;

  return await confirm({ title: t("common.title.discard_changes"), confirm: t("common.action.discard") });
}

async function back(): Promise<void> {
  if (previous.value !== null && (await mayLeaveStep())) await go(previous.value);
}

// The guide put aside, kept where it stands, and the reader taken home.
async function leave(): Promise<void> {
  if (!(await mayLeaveStep())) return;
  if (!(await change({ leave: true, ...draftBody() }))) return;

  await guideOpensAgain();
  await navigateTo("/");
}

watch(step, (now) => {
  if (now !== "talk") room.value = undefined;
});

onMounted(() => void read());

useHead({ title: () => t("guide.title.page") });
</script>
