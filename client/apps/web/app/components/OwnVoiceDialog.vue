<template>
  <!-- A voice of the reader's own added from a public GitHub repository (docs/web.md, 「Settings」, the voice section):
       the voice service fetches its files from the repository; the console keeps none of them. -->
  <SettingsDialog v-model:open="open" :title="$t('personal_voices.title.add')" :dirty="changes" wide>
    <UForm id="own-voice-form" :state="form" class="flex flex-col gap-4" autocomplete="off" @submit="void submit()">
      <UFormField :label="$t('personal_voices.label.name')" name="name" required :help="$t('personal_voices.message.name_hint')" :error="nameFault">
        <UInput v-model="form.name" class="w-full font-mono" autocomplete="off" autocapitalize="off" spellcheck="false" />
      </UFormField>
      <UFormField :label="$t('personal_voices.label.title')" name="title" required :error="faultAt('title')">
        <UInput v-model="form.title" class="w-full" />
      </UFormField>
      <UFormField :label="$t('personal_voices.label.address')" name="address" required :help="$t('personal_voices.message.address_hint')" :error="faultAt('address')">
        <UInput v-model="form.address" type="url" class="w-full" placeholder="https://github.com/…/reference.wav" />
      </UFormField>
      <UFormField :label="$t('personal_voices.label.adapter')" name="adapter" :hint="$t('common.label.optional')" :error="faultAt('adapter')">
        <UInput v-model="form.adapter" type="url" class="w-full" placeholder="https://github.com/…/adapter.safetensors" />
      </UFormField>
      <UFormField :label="$t('personal_voices.label.speaks')" name="speaks" required :error="faultAt('speaks')">
        <ChoiceSelect v-model="form.speaks" :items="languageItems" value-key="value" class="w-full" />
      </UFormField>
      <UFormField :label="$t('personal_voices.label.reference')" name="referenceWords" required :help="$t('personal_voices.message.reference_hint')" :error="faultAt('referenceWords')">
        <GrowingTextarea v-model="form.referenceWords" class="w-full" :rows="2" />
      </UFormField>
      <UFormField :label="$t('personal_voices.label.source')" name="source" required :error="faultAt('source')">
        <UInput v-model="form.source" class="w-full" />
      </UFormField>
      <UFormField :label="$t('personal_voices.label.license')" name="license" required :error="faultAt('license')">
        <UInput v-model="form.license" class="w-full" />
      </UFormField>
      <UFormField :label="$t('personal_voices.label.license_url')" name="licenseUrl" :hint="$t('common.label.optional')" :error="faultAt('licenseUrl')">
        <UInput v-model="form.licenseUrl" type="url" class="w-full" placeholder="https://" />
      </UFormField>

      <UAlert v-if="formRefusal !== undefined" color="error" variant="subtle" :description="formRefusal" />
    </UForm>

    <template #footer="{ close }">
      <MissingLine id="own-voice-missing" :lines="ready ? [] : [$t('personal_voices.error.incomplete')]" />
      <UButton color="neutral" variant="ghost" :label="$t('common.action.cancel')" :disabled="busy" @click="close()" />
      <UButton type="submit" form="own-voice-form" :label="$t('common.action.save')" :loading="busy" :disabled="busy || !ready" :aria-describedby="ready ? undefined : 'own-voice-missing'" />
    </template>
  </SettingsDialog>
</template>

<script setup lang="ts">
import { useOpenedWith } from "bmo-ui/app/domain/form-save";

import { refusalOf, refusedAt } from "~/domain/axes";

import { languageNameIn } from "#shared/languages";
import { skillName } from "#shared/personal-skills";

interface Props {
  // The names the reader's voices already hold, which a new one may not take.
  taken: readonly string[];
  // The codes of the languages the voice service reads.
  languages: readonly string[];
}

const props = defineProps<Props>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ saved: [] }>();
const { t, locale } = useI18n();

const FIELDS = ["name", "title", "address", "adapter", "speaks", "referenceWords", "source", "license", "licenseUrl"] as const;
const empty = () => ({ name: "", title: "", address: "", adapter: "", speaks: new Intl.Locale(locale.value).language, referenceWords: "", source: "", license: "", licenseUrl: "" });
const form = reactive(empty());
const busy = ref(false);
const refusal = ref<{ field: string | null; text: string } | null>(null);

const changes = useOpenedWith(() => ({ ...form }), { open });

// A language the service lists under a retired code beside its current one is offered once.
const languageItems = computed(() =>
  props.languages
    .filter((code) => {
      const current = Intl.getCanonicalLocales(code)[0]!;

      return current === code || !props.languages.includes(current);
    })
    .map((value) => {
      const name = languageNameIn(value, locale.value);

      // A browser may hold no name for a code the service reads.
      return { value, label: name === value ? t("personal_voices.label.language_code", { code: value }) : name };
    })
    .sort((left, right) => left.label.localeCompare(right.label, locale.value))
);
const nameFault = computed(() => {
  if (form.name === "") return faultAt("name");
  if (!skillName(form.name)) return t("personal_voices.message.name_shape");

  return props.taken.includes(form.name) ? t("personal_voices.message.name_taken") : faultAt("name");
});
const ready = computed(
  () =>
    skillName(form.name) &&
    !props.taken.includes(form.name) &&
    [form.title, form.address, form.referenceWords, form.source, form.license].every((value) => value.trim() !== "")
);
const formRefusal = computed(() => faultAt("form"));

function faultAt(place: string): string | undefined {
  return refusedAt(refusal.value, FIELDS, place);
}

watch(
  open,
  (standing) => {
    if (!standing) return;

    Object.assign(form, empty());
    refusal.value = null;
  },
  { immediate: true }
);

async function submit(): Promise<void> {
  if (!ready.value) return;

  busy.value = true;
  refusal.value = null;

  try {
    const { name, ...save } = form;

    await $fetch(`/api/account/personal-voices/${name}`, { method: "PUT", body: save });
    emit("saved");
    open.value = false;
  } catch (error) {
    refusal.value = refusalOf(t, error);
  } finally {
    busy.value = false;
  }
}
</script>
