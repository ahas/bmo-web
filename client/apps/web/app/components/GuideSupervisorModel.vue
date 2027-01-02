<template>
  <!-- The start guide's model step (docs/web.md, 「The start guide」): one of the providers that can answer now, then a
       model it holds, and the way to connect another supply. -->
  <div class="flex flex-col gap-4">
    <UFormField :label="$t('guide.label.provider')" name="provider">
      <ChoiceSelect v-model="provider" :items="providerItems" value-key="value" class="w-full" :aria-label="$t('guide.label.provider')" />
    </UFormField>
    <UFormField :label="$t('guide.label.model')" name="model">
      <ChoiceSelect v-model="model" :items="modelItems" value-key="value" class="w-full" :loading="reading" :aria-label="$t('guide.label.model')" />
    </UFormField>
    <div v-if="failure !== ''" class="flex flex-col items-end gap-2">
      <p role="alert" class="w-full break-words text-sm text-error">{{ failure }}</p>
      <UButton color="neutral" variant="subtle" icon="i-material-symbols-refresh" :label="$t('common.action.retry')" :loading="reading" @click="void readModels()" />
    </div>
    <div class="flex justify-end">
      <UButton color="neutral" variant="ghost" icon="i-material-symbols-add-link" :label="$t('guide.action.connect_other')" @click="emit('connect')" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { failureText } from "bmo-ui/app/domain/errors";

import type { ProviderModelsView, ProviderView } from "#shared/axes";

const props = defineProps<{ answering: string[] }>();
const provider = defineModel<string>("provider", { required: true });
const model = defineModel<string>("model", { required: true });
const emit = defineEmits<{ connect: [] }>();

const { t } = useI18n();
const providers = ref<ProviderView[]>([]);
const models = ref<string[]>([]);
const reading = ref(false);
const failure = ref("");

const providerItems = computed(() => props.answering.map((name) => ({ value: name, label: providers.value.find((one) => one.name === name)?.label ?? name })));
const modelItems = computed(() => models.value.map((one) => ({ value: one, label: one })));

// The models of the provider standing; a model it does not hold gives way to its first.
async function readModels(): Promise<void> {
  const chosen = provider.value;

  models.value = [];
  if (chosen === "") return;

  reading.value = true;
  failure.value = "";
  try {
    const held = (await $fetch<ProviderModelsView>(`/api/provider-models/${encodeURIComponent(chosen)}`)).models.map((one) => one.id);

    if (chosen !== provider.value) return;
    models.value = held;
    if (!held.includes(model.value)) model.value = held[0] ?? "";
  } catch (error) {
    failure.value = failureText(error, t("guide.error.models_unread"));
  } finally {
    reading.value = false;
  }
}

watch(provider, () => void readModels(), { immediate: true });

onMounted(async () => {
  try {
    providers.value = await $fetch<ProviderView[]>("/api/providers");
  } catch (error) {
    failure.value = failureText(error, t("guide.error.read_failed"));
  }
});
</script>
