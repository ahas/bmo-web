<!-- The agents of the sidebar section: the whole block's switch, then each agent's in its branch, found by a search. -->
<template>
  <div class="flex flex-col gap-4 pt-3">
    <SettingsGroup>
      <SettingsRow :label="$t('screens.label.show_agents')">
        <USwitch
          :model-value="chosen.shown"
          :aria-label="$t('screens.label.show_agents')"
          @update:model-value="(shown: boolean) => void layout.change({ kind: 'show-agents', shown })"
        />
      </SettingsRow>
    </SettingsGroup>
    <ContentSkeleton v-if="initial" :rows="3" list-class="flex flex-col" :label="$t('screens.status.agents_loading')">
      <div class="flex h-10 items-center gap-2">
        <SkeletonBar class="h-4 w-32" />
      </div>
    </ContentSkeleton>
    <FailedRead v-else-if="failed" class="py-3" :message="$t('screens.error.agents_failed')" :reading="false" @retry="void refresh()" />
    <template v-else>
      <UInput v-model="query" icon="i-material-symbols-search" :placeholder="$t('screens.placeholder.find_agent')" :aria-label="$t('screens.placeholder.find_agent')" />
      <EmptyState v-if="found.length === 0" class="py-3" :text="searchPhrase(query) === '' ? $t('screens.status.no_agents_to_show') : $t('common.status.no_match')" />
      <SettingsGroup v-for="group in found" :key="group.key" :title="group.label">
        <div v-for="agent in group.agents" :key="agent.name" class="flex min-h-10 min-w-0 items-center gap-2">
          <span class="min-w-0 flex-1 truncate text-sm"><SearchText :text="agent.label" :query="query" /></span>
          <USwitch
            :model-value="!hidden.has(agent.name)"
            :disabled="!chosen.shown"
            :aria-label="$t('screens.aria.show_named', { name: agent.label })"
            @update:model-value="(shown: boolean) => void layout.change({ kind: 'show-agent', agent: agent.name, shown })"
          />
        </div>
      </SettingsGroup>
    </template>
  </div>
</template>

<script setup lang="ts">
import { matchFields, searchPhrase } from "bmo-ui/shared/search";

import { agentGroups } from "~/domain/agents";
import { useAgentCatalogue } from "~/domain/catalogue";
import { useHeldRoomList } from "~/domain/room-list";

import type { SidebarLayoutBook } from "~/domain/sidebar-layout-book";

const props = defineProps<{ layout: SidebarLayoutBook }>();

const { t } = useI18n();
const { agents, initial, failed, refresh } = useAgentCatalogue();
const { data: rooms } = useHeldRoomList();

const query = ref("");
const chosen = computed(() => props.layout.value.value.agents);
const hidden = computed(() => new Set(chosen.value.hidden));

const found = computed(() => {
  const groups = agentGroups(t, [...agents.value.agents], rooms.value);

  if (searchPhrase(query.value) === "") return groups;

  return groups.flatMap((group) => {
    const held = group.agents.filter((agent) => matchFields([{ label: "", text: agent.label, shown: true }], query.value) !== null);

    return held.length === 0 ? [] : [{ ...group, agents: held }];
  });
});
</script>
