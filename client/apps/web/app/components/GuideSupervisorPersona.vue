<template>
  <!-- The start guide's persona step (docs/web.md, 「The start guide」): no persona, one written by hand or one picked
       from the marketplace, which stands as chosen only once picked. -->
  <div class="flex flex-col gap-4">
    <URadioGroup :model-value="persona" :items="items" value-key="value" variant="card" class="w-full" @update:model-value="choose" />
    <UFormField v-if="persona === 'own'" :label="$t('guide.label.persona_text')" name="personaText">
      <GrowingTextarea v-model="text" class="w-full" :rows="4" :maxlength="100000" :placeholder="$t('guide.message.persona_example')" />
    </UFormField>
    <div v-if="persona === 'marketplace'" class="flex min-w-0 flex-wrap items-center justify-end gap-3">
      <span class="min-w-0 flex-1 basis-40 break-words font-medium text-highlighted">{{ props.title }}</span>
      <UButton color="neutral" variant="outline" size="sm" :label="$t('persona_picker.action.other')" @click="picking = true" />
    </div>
    <PersonaPictureSwitch v-if="persona === 'marketplace' && props.picture !== null" v-model="wear" :src="props.picture" />
    <PersonaPicker v-model:open="picking" install-path="/api/me/guide/persona" :before="keptForInstall" @picked="(picked: PersonaPick) => emit('picked', picked)" />
  </div>
</template>

<script setup lang="ts">
import type { PersonaPick } from "~/domain/public-plugins";
import type { GuidePersonaKind } from "#shared/guide";

const props = defineProps<{
  // The title of the marketplace persona chosen.
  title: string;
  // Keeps the choices, whose model an install is reviewed on; false where they were not kept.
  keep: () => Promise<boolean>;
  // The picture of the persona picked in this visit, where it has one.
  picture: string | null;
}>();
const wear = defineModel<boolean>("wear", { required: true });
const persona = defineModel<GuidePersonaKind>("persona", { required: true });
const text = defineModel<string>("text", { required: true });
const emit = defineEmits<{ picked: [persona: PersonaPick] }>();

const { t } = useI18n();
const picking = ref(false);
const items = computed<{ value: GuidePersonaKind; label: string; description: string }[]>(() => [
  { value: "none", label: t("guide.label.persona_none"), description: t("guide.label.persona_none_line") },
  { value: "own", label: t("guide.label.persona_own"), description: t("guide.label.persona_own_line") },
  { value: "marketplace", label: t("persona_picker.action.browse"), description: t("persona_picker.label.browse_line") }
]);

function choose(kind: GuidePersonaKind): void {
  if (kind === "marketplace") picking.value = true;
  else persona.value = kind;
}

async function keptForInstall(): Promise<string | null> {
  return (await props.keep()) ? null : t("guide.error.failed");
}
</script>
