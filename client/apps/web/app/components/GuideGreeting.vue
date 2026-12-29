<template>
  <!-- One greeting of the supervisor about to be made (docs/web.md, 「The start guide」), beside its face and name: heard
       on a press with the choices as they stand, and dropped as soon as one of them changes. -->
  <div class="flex flex-col gap-3 rounded-lg bg-elevated p-3">
    <div class="flex min-w-0 flex-wrap items-center justify-end gap-3">
      <UAvatar v-bind="face" size="lg" class="shrink-0" />
      <span class="min-w-0 flex-1 basis-24 break-words font-medium text-highlighted">{{ draft.name.trim() }}</span>
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        :icon="failure === '' ? 'i-material-symbols-waving-hand-outline' : 'i-material-symbols-refresh'"
        :label="$t(failure === '' ? 'guide.action.greet' : 'guide.action.retry')"
        :loading="asking"
        :disabled="asking || !ready"
        @click="void greet()"
      />
    </div>
    <p v-if="said !== ''" role="status" class="whitespace-pre-line break-words text-base text-default">{{ said }}</p>
    <p v-if="failure !== ''" role="alert" class="break-words text-sm text-error">{{ failure }}</p>
  </div>
</template>

<script setup lang="ts">
import { failureText } from "bmo-ui/app/domain/errors";

import type { AvatarProps } from "@nuxt/ui";
import type { GuideDraft } from "#shared/guide";

const props = defineProps<{
  draft: GuideDraft;
  face: AvatarProps;
  ready: boolean;
  // Keeps the choices, which the greeting is made from; false where they were not kept.
  keep: () => Promise<boolean>;
}>();

const { t } = useI18n();
const said = ref("");
const failure = ref("");
const asking = ref(false);
const chosen = computed(() => JSON.stringify(props.draft));

watch(chosen, () => {
  said.value = "";
  failure.value = "";
});

async function greet(): Promise<void> {
  const asked = chosen.value;

  asking.value = true;
  said.value = "";
  failure.value = "";
  try {
    if (!(await props.keep())) return;

    const answer = await $fetch<{ text: string }>("/api/me/guide/greeting", { method: "POST" });

    if (asked === chosen.value) said.value = answer.text;
  } catch (error) {
    if (asked === chosen.value) failure.value = failureText(error, t("guide.error.greeting_unanswered"));
  } finally {
    asking.value = false;
  }
}
</script>
