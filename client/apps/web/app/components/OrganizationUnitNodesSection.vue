<template>
  <!-- The nodes the unit chosen holds and the machines of its people, a section of the chart page (docs/web.md,
       「System and organisation」): the unit the tree chooses, the company itself where none is. -->
  <div v-if="unit > 0" class="flex flex-col gap-6">
    <OrganizationUnitNodes :unit="unit" />
    <OrganizationUnitMachines :key="unit" :unit="unit" />
  </div>
</template>

<script setup lang="ts">
import { UNIT_KEY } from "~/domain/organization";

import type { Organization } from "~/domain/organization";

const props = withDefaults(defineProps<{ company?: Organization }>(), { company: undefined });

const route = useRoute();

const unit = computed(() => {
  const chosen = Number(route.query[UNIT_KEY]);

  return Number.isInteger(chosen) && chosen > 0 ? chosen : (props.company?.id ?? 0);
});
</script>
