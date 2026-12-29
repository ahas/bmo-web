<template>
  <!-- The reviewer of memories on the agent policies (docs/web.md, 「System and organisation」): which agent reads over
       what a recall brings up, or none, as the brain holds it, chosen in one cell that saves it at once. -->
  <section class="flex min-w-0 flex-col" aria-labelledby="memory-reviewer-title">
    <div class="flex min-h-12 items-center gap-2 border-y border-default px-4 py-2">
      <h2 id="memory-reviewer-title" class="text-base font-semibold text-highlighted">{{ $t("agents.label.memory_reviewer") }}</h2>
    </div>

    <ReadFailure
      v-if="error && !held"
      class="mx-4 my-4 w-auto"
      :failure="readFailure"
      :message="failureText(error, $t('agents.error.memory_reviewer_read_failed'))"
      :reading="status === 'pending'"
      @retry="refresh()"
    />

    <DataTableSkeleton v-else-if="!held" :headers="tableHeaders(columns)" :rows="1" :label="$t('agents.status.memory_reviewer_loading')" />

    <template v-else>
      <DataTable :data="[held]" :columns="columns">
        <template #agent-cell>
          <SettingsChoiceCell :value="value" :items="items" :label="$t('agents.label.reviewer')" :save="choose">
            <SearchText class="ps-2 font-medium text-highlighted" :text="chosen.label" :query="props.query" />
            <span v-if="chosen.detail !== ''" class="ps-2 text-muted">{{ chosen.detail }}</span>
          </SettingsChoiceCell>
        </template>
      </DataTable>

      <p v-if="resting !== null" class="flex items-start gap-2 px-4 py-3 text-sm text-warning" role="status">
        <UIcon name="i-material-symbols-pause-circle-outline" class="mt-0.5 size-4 shrink-0" />
        <span class="min-w-0">{{ resting }}</span>
      </p>
    </template>
  </section>
</template>

<script setup lang="ts">
import { useChoiceLooks } from "~/domain/room-choices";
import { modelLabel } from "~/domain/status";
import { providerLabel } from "~/domain/supply";
import { tableHeaders } from "bmo-ui/app/domain/column-widths";
import { failureText } from "bmo-ui/app/domain/errors";
import { useReadFailure } from "~/domain/events";

import type { MemoryReviewerChoicesView, MemoryReviewerView, ReviewerAgentView } from "#shared/axes";
import type { CellChoice } from "bmo-ui/app/domain/settings-cells";
import type { TableColumn } from "@nuxt/ui";

const props = withDefaults(defineProps<{ query?: string }>(), { query: "" });
const { t } = useI18n();
const { agentLook } = useChoiceLooks();

// Values no agent's name can be, since a name starts with a letter and a list's value is never empty.
const DEFAULT = "-";
const OFF = "--";

// The brain's codes of why no ask is read (its `docs/boundary-api.md`, 「The reviewer」), each with its sentence.
const RESTING: Readonly<Record<string, string>> = {
  "unknown-agent": "agents.status.reviewer_unknown_agent",
  "agent-off": "agents.status.reviewer_agent_off",
  "no-road": "agents.status.reviewer_no_road",
  "road-closed": "agents.status.reviewer_road_closed",
  "no-answer": "agents.status.reviewer_no_answer",
  "text-only": "agents.status.reviewer_text_only",
  unreachable: "agents.status.reviewer_unreachable",
  "no-gateway": "agents.status.reviewer_no_gateway",
  refused: "agents.status.reviewer_refused"
};

const { data, error, refresh, status } = useAsyncData<MemoryReviewerChoicesView>("memory-reviewer", () => $fetch<MemoryReviewerChoicesView>("/api/memory-reviewer"), { lazy: true, server: false });

const held = computed(() => data.value ?? null);
const readFailure = useReadFailure({ failed: () => !!error.value && !held.value, reading: () => status.value === "pending", reread: () => void refresh() });

const value = computed(() => (held.value?.on ? held.value.agent ?? DEFAULT : OFF));

// An agent's name where it stands under another label, then the provider and the model its road goes out on.
function detailOf(agent: ReviewerAgentView): string {
  return [
    agent.label === null || agent.label === agent.name ? "" : agent.name,
    ...(agent.provider === null || agent.model === null ? [t("agents.label.reviewer_without_model")] : [providerLabel(t, agent.provider), modelLabel(agent.model)])
  ].filter((part) => part !== "").join(" · ");
}

const items = computed<CellChoice[]>(() => [
  { value: DEFAULT, label: t("agents.label.reviewer_default") },
  ...(held.value?.agents ?? []).map((one) => ({ value: one.name, label: one.label ?? one.name, ...agentLook(one.name, one.label ?? one.name), description: detailOf(one) })),
  { value: OFF, label: t("agents.label.reviewer_off") }
]);

// What the cell shows: an agent the agency no longer lists by its name alone.
const chosen = computed<{ label: string; detail: string }>(() => {
  if (value.value === OFF) return { label: t("agents.label.reviewer_off"), detail: "" };
  if (value.value === DEFAULT) return { label: t("agents.label.reviewer_default"), detail: "" };

  const listed = held.value?.agents.find((one) => one.name === value.value);

  return listed === undefined ? { label: value.value, detail: "" } : { label: listed.label ?? listed.name, detail: detailOf(listed) };
});

const resting = computed<string | null>(() => {
  const code = held.value?.resting ?? null;

  if (code === null) return null;

  const key = RESTING[code];

  return key === undefined ? t("agents.status.reviewer_other", { code }) : t(key);
});

const columns = computed<TableColumn<MemoryReviewerChoicesView>[]>(() => [{ accessorKey: "agent", header: t("agents.label.reviewer") }]);

async function choose(picked: string | number): Promise<string | null> {
  try {
    const body = picked === OFF ? { on: false, agent: null } : { on: true, agent: picked === DEFAULT ? null : String(picked) };
    const saved = await $fetch<MemoryReviewerView>("/api/memory-reviewer", { method: "PUT", body });

    if (data.value) data.value = { ...data.value, ...saved };

    return null;
  } catch (failure) {
    return failureText(failure, t("common.error.save_failed"));
  }
}
</script>
