<template>
  <!-- A refused act of the marketplace's (docs/web.md, 「App catalogue」): its sentence, and the reason the tool host
       gave, opened on request. -->
  <div v-if="props.refused !== null" class="flex min-w-0 flex-col gap-1">
    <p role="alert" class="break-words text-sm text-error">{{ props.refused.text }}</p>
    <UCollapsible v-if="props.refused.detail !== ''" class="flex min-w-0 flex-col gap-1">
      <UButton
        color="neutral"
        variant="link"
        size="sm"
        class="group self-start p-0"
        trailing-icon="i-material-symbols-keyboard-arrow-down"
        :ui="{ trailingIcon: 'group-data-[state=open]:rotate-180 transition-transform' }"
        :label="$t('app_catalogue.action.refusal_reason')"
      />
      <template #content>
        <TranslatedText :text="props.refused.detail" kind="document" text-class="break-words text-sm" />
      </template>
    </UCollapsible>
  </div>
</template>

<script setup lang="ts">
import type { CatalogueRefused } from "~/domain/app-catalogue";

interface Props {
  refused: CatalogueRefused | null;
}

const props = defineProps<Props>();
</script>
