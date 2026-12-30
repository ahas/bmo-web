<template>
  <!-- The start guide's persona step (docs/web.md, 「The start guide」): no persona, or one written by hand. -->
  <div class="flex flex-col gap-4">
    <URadioGroup v-model="persona" :items="items" value-key="value" variant="card" class="w-full" />
    <UFormField v-if="persona === 'own'" :label="$t('guide.label.persona_text')" name="personaText">
      <GrowingTextarea v-model="text" class="w-full" :rows="4" :maxlength="100000" :placeholder="$t('guide.message.persona_example')" />
    </UFormField>
  </div>
</template>

<script setup lang="ts">
import type { GuidePersonaKind } from "#shared/guide";

const persona = defineModel<GuidePersonaKind>("persona", { required: true });
const text = defineModel<string>("text", { required: true });

const { t } = useI18n();
const items = computed<{ value: GuidePersonaKind; label: string; description: string }[]>(() => [
  { value: "none", label: t("guide.label.persona_none"), description: t("guide.label.persona_none_line") },
  { value: "own", label: t("guide.label.persona_own"), description: t("guide.label.persona_own_line") }
]);
</script>
