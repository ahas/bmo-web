<template>
  <!-- While no supervisor stands (docs/web.md, 「The start guide」): one band over every screen of the shell, leading the
       administrator to make it and telling anyone else that it is being made ready. -->
  <div v-if="missing === true" role="status" class="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-elevated px-4 py-2">
    <p class="min-w-0 flex-1 break-keep text-sm text-highlighted">{{ $t(administrator ? "guide.message.supervisor_missing" : "guide.message.supervisor_preparing") }}</p>
    <UButton v-if="administrator" :to="GUIDE_PATH" size="sm" :label="$t('guide.action.make_supervisor')" />
  </div>
</template>

<script setup lang="ts">
import { isAdministrator } from "~/domain/access";
import { useLiveRefresh } from "~/domain/events";
import { GUIDE_PATH, readSupervisorMissing, supervisorMissingState } from "~/domain/guide";

const { session } = useUserSession();
const missing = supervisorMissingState();
const administrator = computed(() => isAdministrator(session.value));

// Read again only until a supervisor stands.
function reread(): void {
  if (missing.value !== false) void readSupervisorMissing();
}

useLiveRefresh(reread, { on: ["agency-catalogue"], everyMs: 60_000 });
onMounted(reread);
</script>
