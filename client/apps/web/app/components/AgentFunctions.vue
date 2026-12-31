<template>
  <!-- The agent of each feature on the agent policies (docs/web.md, 「System and organisation」): which agent reads over
       what a recall brings up, as the brain holds it, and which takes each feature the agency names, each chosen in
       one cell that saves it at once, with why a feature rests under it. -->
  <section class="flex min-w-0 flex-col" aria-labelledby="agent-functions-title">
    <div class="flex min-h-12 items-center gap-2 border-y border-default px-4 py-2">
      <h2 id="agent-functions-title" class="text-base font-semibold text-highlighted">{{ $t("agents.label.agent_functions") }}</h2>
    </div>

    <ReadFailure
      v-if="review.error.value && !review.data.value"
      class="mx-4 my-4 w-auto"
      :failure="reviewFailure"
      :message="failureText(review.error.value, $t('agents.error.memory_reviewer_read_failed'))"
      :reading="review.status.value === 'pending'"
      @retry="review.refresh()"
    />
    <ReadFailure
      v-if="features.error.value && !features.data.value"
      class="mx-4 my-4 w-auto"
      :failure="featuresFailure"
      :message="failureText(features.error.value, $t('agents.error.agent_functions_read_failed'))"
      :reading="features.status.value === 'pending'"
      @retry="features.refresh()"
    />

    <DataTableSkeleton v-if="reading" :headers="tableHeaders(columns)" :rows="6" :label="$t('agents.status.agent_functions_loading')" />

    <DataTable v-else-if="rows.length > 0" class="max-sm:[&_table]:min-w-0" :data="rows" :columns="columns" :row-key="(row: FunctionRow) => row.key">
      <template #feature-cell="{ row }">
        <SearchText class="block px-4 py-2 font-medium break-keep whitespace-normal text-highlighted" :text="row.original.feature" :query="props.query" />
      </template>
      <template #agent-cell="{ row }">
        <div class="flex min-w-0 flex-col">
          <SettingsChoiceCell :value="row.original.value" :items="row.original.items" :label="row.original.feature" :save="row.original.save">
            <SearchText class="ps-2 font-medium whitespace-normal wrap-anywhere text-highlighted" :text="row.original.chosen" :query="props.query" />
            <span v-if="row.original.detail !== ''" class="ps-2 whitespace-normal wrap-anywhere text-muted">{{ row.original.detail }}</span>
          </SettingsChoiceCell>
          <p v-for="line in row.original.passed" :key="line" class="ps-4 pe-4 pb-2 text-sm whitespace-normal wrap-anywhere text-warning">{{ line }}</p>
          <p v-if="row.original.resting !== null" class="flex items-start gap-2 ps-4 pe-4 pb-2 text-sm whitespace-normal text-warning" role="status">
            <UIcon name="i-material-symbols-pause-circle-outline" class="mt-0.5 size-4 shrink-0" />
            <span class="min-w-0">{{ row.original.resting }}</span>
          </p>
          <ul v-if="row.original.wanting.length > 0" class="ps-10 pe-4 pb-2 text-sm whitespace-normal wrap-anywhere text-muted">
            <li v-for="line in row.original.wanting" :key="line">{{ line }}</li>
          </ul>
        </div>
      </template>
    </DataTable>

    <div v-if="waiting.length > 0" class="border-t border-default px-4 py-3">
      <h3 class="text-sm font-semibold text-highlighted">{{ $t("agents.label.wanting_roles") }}</h3>
      <dl class="mt-2 flex flex-col gap-2 text-sm">
        <div v-for="one in waiting" :key="one.role" class="min-w-0">
          <dt class="font-medium text-highlighted">{{ one.label }}</dt>
          <dd v-for="line in wantingLines(one)" :key="line" class="wrap-anywhere text-muted">{{ line }}</dd>
        </div>
      </dl>
    </div>
  </section>
</template>

<script setup lang="ts">
import { useChoiceLooks } from "~/domain/room-choices";
import { modelLabel } from "~/domain/status";
import { providerLabel } from "~/domain/supply";
import { tableHeaders } from "bmo-ui/app/domain/column-widths";
import { failureText } from "bmo-ui/app/domain/errors";
import { useReadFailure } from "~/domain/events";

import type { AgentFunctionChoicesView, AgentFunctionView, ChoosableAgentView, MemoryReviewerChoicesView, MemoryReviewerView, UnusedModelView, WantingRoleView } from "#shared/axes";
import type { CellChoice } from "bmo-ui/app/domain/settings-cells";
import type { TableColumn } from "@nuxt/ui";

const props = withDefaults(defineProps<{ query?: string }>(), { query: "" });
const { t } = useI18n();
const { agentLook } = useChoiceLooks();

// Values no agent's name can be, since a name starts with a letter and a list's value is never empty.
const DEFAULT = "-";
const OFF = "--";

// The word of each feature the pack knows; a feature with none stands under its own name.
const FEATURES: Readonly<Record<string, string>> = {
  "picture-reader": "agents.label.function_of.picture_reader",
  "challenge-reader": "agents.label.function_of.challenge_reader",
  "screen-watcher": "agents.label.function_of.screen_watcher",
  "speech-mender": "agents.label.function_of.speech_mender",
  research: "agents.label.function_of.research",
  "research-review": "agents.label.function_of.research_review"
};

// The codes of why a feature rests, the agency's and the brain's, each with its sentence.
const RESTING: Readonly<Record<string, string>> = {
  "unknown-agent": "agents.status.function_unknown_agent",
  "agent-off": "agents.status.function_agent_off",
  "no-road": "agents.status.function_no_road",
  "road-closed": "agents.status.function_road_closed",
  "no-answer": "agents.status.function_no_answer",
  "text-only": "agents.status.function_text_only",
  unreachable: "agents.status.function_unreachable",
  "no-gateway": "agents.status.function_no_gateway",
  refused: "agents.status.function_refused"
};

// The codes of why a model was passed over or not given to a role, each with its sentence.
const UNUSED: Readonly<Record<string, string>> = {
  "not-owner": "agents.status.model_not_owner",
  closed: "agents.status.model_closed",
  refused: "agents.status.model_refused",
  failed: "agents.status.model_failed",
  "wrong-answer": "agents.status.model_wrong_answer",
  "no-pictures": "agents.status.model_no_pictures",
  "no-answer": "agents.status.model_no_answer"
};

// The role the brain's memory review is asked of where no agent is picked for it.
const REVIEW_ROLE = "reviewer";

interface FunctionRow {
  role: string;
  passed: string[];
  wanting: string[];
  key: string;
  feature: string;
  value: string;
  items: CellChoice[];
  chosen: string;
  detail: string;
  resting: string | null;
  save: (value: string | number) => Promise<string | null>;
}

const review = useAsyncData<MemoryReviewerChoicesView>("memory-reviewer", () => $fetch<MemoryReviewerChoicesView>("/api/memory-reviewer"), { lazy: true, server: false });
const features = useAsyncData<AgentFunctionChoicesView>("agent-functions", () => $fetch<AgentFunctionChoicesView>("/api/agent-functions"), { lazy: true, server: false });

const reviewFailure = useReadFailure({ failed: () => !!review.error.value && !review.data.value, reading: () => review.status.value === "pending", reread: () => void review.refresh() });
const featuresFailure = useReadFailure({ failed: () => !!features.error.value && !features.data.value, reading: () => features.status.value === "pending", reread: () => void features.refresh() });

// One table from two reads, drawn once each has answered or failed.
const reading = computed(() => [review, features].some((one) => !one.data.value && !one.error.value));

function roadOf(provider: string | null, model: string | null): string[] {
  return provider === null || model === null ? [] : [providerLabel(t, provider), modelLabel(model)];
}

// An agent's name where it stands under another label, then the provider and the model its road goes out on.
function detailOf(agent: ChoosableAgentView): string {
  const road = roadOf(agent.provider, agent.model);

  return [agent.label === null || agent.label === agent.name ? "" : agent.name, ...(road.length === 0 ? [t("agents.label.function_without_model")] : road)]
    .filter((part) => part !== "")
    .join(" · ");
}

function itemsOf(agents: ChoosableAgentView[]): CellChoice[] {
  return [
    { value: DEFAULT, label: t("agents.label.function_default") },
    ...agents.map((one) => ({ value: one.name, label: one.label ?? one.name, ...agentLook(one.name, one.label ?? one.name), description: detailOf(one) })),
    { value: OFF, label: t("agents.label.function_off") }
  ];
}

// What a cell shows: an agent the agency no longer lists by its name alone, and the default with the road it takes. A
// feature's road is the one that answers it; with none told, the picked agent's own stands.
function shownOf(value: string, agents: ChoosableAgentView[], road: string[] | null): { chosen: string; detail: string } {
  if (value === OFF) return { chosen: t("agents.label.function_off"), detail: "" };
  if (value === DEFAULT) return { chosen: t("agents.label.function_default"), detail: (road ?? []).join(" · ") };

  const listed = agents.find((one) => one.name === value);

  if (listed === undefined) return { chosen: value, detail: (road ?? []).join(" · ") };

  const name = listed.label === null || listed.label === listed.name ? "" : listed.name;

  return { chosen: listed.label ?? listed.name, detail: road === null ? detailOf(listed) : [name, ...road].filter((part) => part !== "").join(" · ") };
}

function unusedLine(one: UnusedModelView): string {
  const key = UNUSED[one.code];

  return `${roadOf(one.provider, one.model).join(" · ")}: ${key === undefined ? one.code : t(key)}`;
}

function wantingLines(one: WantingRoleView): string[] {
  return one.models.length === 0 ? [t("agents.status.no_model_registered")] : one.models.map(unusedLine);
}

// A feature switched off by choice says nothing; with no agent picked, an unknown one means none can take it.
function restingOf(code: string | null, picked: string | null): string | null {
  if (code === null || code === "function-off") return null;
  if (code === "unknown-agent" && picked === null) return t("agents.status.function_unassigned");

  const key = RESTING[code];

  return key === undefined ? t("agents.status.function_other", { code }) : t(key);
}

async function saved(write: () => Promise<void>): Promise<string | null> {
  try {
    await write();

    return null;
  } catch (failure) {
    return failureText(failure, t("common.error.save_failed"));
  }
}

function wantingOf(role: string): string[] {
  const found = features.data.value?.wanting.find((one) => one.role === role);

  return found === undefined ? [] : wantingLines(found);
}

function reviewRow(held: MemoryReviewerChoicesView): FunctionRow {
  const value = held.on ? held.agent ?? DEFAULT : OFF;

  return {
    key: "memory-review",
    feature: t("agents.label.memory_reviewer"),
    value,
    items: itemsOf(held.agents),
    ...shownOf(value, held.agents, null),
    role: REVIEW_ROLE,
    passed: [],
    wanting: value === DEFAULT ? wantingOf(REVIEW_ROLE) : [],
    resting: restingOf(held.resting, held.agent),
    save: (picked) =>
      saved(async () => {
        const body = picked === OFF ? { on: false, agent: null } : { on: true, agent: picked === DEFAULT ? null : String(picked) };
        const now = await $fetch<MemoryReviewerView>("/api/memory-reviewer", { method: "PUT", body });

        if (review.data.value) review.data.value = { ...review.data.value, ...now };
      })
  };
}

function featureRow(one: AgentFunctionView, agents: ChoosableAgentView[]): FunctionRow {
  const word = FEATURES[one.name];
  const value = one.agent === null ? DEFAULT : one.agent === "off" ? OFF : one.agent;

  return {
    key: `feature:${one.name}`,
    feature: word === undefined ? one.name : t(word),
    value,
    items: itemsOf(agents),
    ...shownOf(value, agents, roadOf(one.provider, one.model)),
    role: one.role,
    passed: one.passed.map((each) => t("agents.status.model_passed", { model: unusedLine(each) })),
    wanting: value === DEFAULT && one.code === "no-road" ? wantingOf(one.role) : [],
    resting: restingOf(one.code, one.agent),
    save: (picked) =>
      saved(async () => {
        const agent = picked === OFF ? "off" : picked === DEFAULT ? null : String(picked);
        const now = await $fetch<AgentFunctionView>(`/api/agent-functions/${encodeURIComponent(one.name)}`, { method: "PUT", body: { agent } });
        const held = features.data.value;

        if (held) features.data.value = { ...held, functions: held.functions.map((each) => (each.name === now.name ? now : each)) };
      })
  };
}

const rows = computed<FunctionRow[]>(() => [
  ...(review.data.value ? [reviewRow(review.data.value)] : []),
  ...(features.data.value?.functions.map((one) => featureRow(one, features.data.value!.agents)) ?? [])
]);

// The waiting roles no row above tells of.
const waiting = computed<WantingRoleView[]>(() => {
  const told = new Set(rows.value.filter((row) => row.wanting.length > 0).map((row) => row.role));

  return (features.data.value?.wanting ?? []).filter((one) => !told.has(one.role));
});

const columns = computed<TableColumn<FunctionRow>[]>(() => [
  { accessorKey: "feature", header: t("agents.label.function") },
  { id: "agent", header: t("agents.label.function_agent") }
]);
</script>
