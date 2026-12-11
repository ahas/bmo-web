<template>
  <!-- One person's machines tab, read-only (docs/web.md, 「System and organisation」, the people tab): the machine their
       account is bound to once and agency's records of their other nodes, each row one the reader holds `admin` on. The
       machine dialog in the management menu stays where they are changed. -->
  <section class="flex min-w-0 flex-col" :aria-label="$t('roster.label.machine')" data-person-machines>
    <FailedRead v-if="machines.failure.value !== ''" class="px-4 py-3" :message="machines.failure.value" :reading="machines.reading.value" @retry="machines.read" />
    <ContentSkeleton v-else-if="machines.data.value === null" :rows="2" list-class="flex flex-col divide-y divide-default" :label="$t('roster.status.machines_loading')">
      <div class="flex items-center gap-3 px-4 py-3">
        <SkeletonLine width="w-1/3" />
      </div>
    </ContentSkeleton>
    <EmptyState v-else-if="machines.data.value.length === 0" class="px-4 py-3" :text="$t('roster.label.no_machines')" />

    <SettingsTable v-else :data="machines.data.value" :columns="columns" :row-key="(row: PersonMachineRow) => row.name" fit data-person-machines-table>
      <template #machine-cell="{ row }">
        <span :class="CELL_TEXT" class="flex-row flex-wrap items-center justify-start gap-2 ps-4" :data-person-machine="row.original.name">
          <span v-if="row.original.label !== null" class="min-w-0 truncate text-sm font-medium text-highlighted" :title="row.original.name">{{ row.original.label }}</span>
          <code v-else class="min-w-0 truncate text-sm">{{ row.original.name }}</code>
          <UBadge v-if="row.original.own" color="neutral" variant="subtle" :label="$t('organization.status.own_node')" data-person-machine-own />
          <UBadge v-if="row.original.coOwned" color="neutral" variant="subtle" :label="$t('machines.label.co_owned')" data-person-machine-co-owned />
          <UBadge v-if="row.original.default" color="primary" variant="subtle" :label="$t('machines.label.default_node')" data-person-machine-default />
        </span>
      </template>
      <template #state-cell="{ row }">
        <span :class="CELL_TEXT">
          <UBadge :color="row.original.attached ? 'success' : 'warning'" variant="subtle" :label="stateOf(row.original)" data-person-machine-state />
        </span>
      </template>
      <template #kind-cell="{ row }">
        <span :class="CELL_TEXT"><span class="truncate text-sm text-toned">{{ row.original.kind === null ? "" : $t(row.original.kind === "desktop" ? "machines.label.desktop" : "machines.label.installed") }}</span></span>
      </template>
    </SettingsTable>
  </section>
</template>

<script setup lang="ts">
import { groupRead } from "~/domain/group-read";
import { personBase } from "~/domain/person-panes";
import { CELL_TEXT } from "~/domain/settings-cells";

import type { PersonPaneProps } from "~/domain/person-panes";
import type { SettingsColumn } from "~/domain/settings-columns";
import type { PersonMachineRow } from "#shared/person-machine";

const props = defineProps<PersonPaneProps>();

const { t } = useI18n();

const machines = groupRead(() => $fetch<PersonMachineRow[]>(`${personBase(props.user)}/machines`), t("roster.error.machines_read_failed"));

const columns = computed<SettingsColumn<PersonMachineRow>[]>(() => [
  { id: "machine", header: t("machines.label.name") },
  { id: "state", header: t("machines.label.state") },
  { id: "kind", header: t("machines.label.kind"), fold: 1 }
]);

// A connection agency holds no record of yet is the one being confirmed while it is attached.
function stateOf(row: PersonMachineRow): string {
  if (!row.attached) return t("machines.status.waiting");

  return t(row.pending ? "machines.status.settling" : "machines.status.attached");
}

onMounted(() => void machines.read());
</script>
