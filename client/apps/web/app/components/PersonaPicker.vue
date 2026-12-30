<template>
  <!-- A persona picked from the public lists (docs/web.md, 「App catalogue」): the plugins holding one, a plugin not
       yet installed read, asked about and reviewed as any repository install is, and the persona told as `picked`,
       asked here where the plugin holds several. -->
  <SettingsDialog v-model:open="open" wide :title="$t('persona_picker.title.choose')">
    <p v-if="refusal !== ''" role="alert" class="break-words text-sm text-error">{{ refusal }}</p>

    <PublicPluginList v-show="offered === null" contents="persona" contents-fixed :installed="installed" @pick="(plugin, source) => void pick(plugin, source)" />

    <div v-if="offered !== null" class="flex min-w-0 flex-col gap-3">
      <p class="text-sm text-muted">{{ $t("persona_picker.label.which") }}</p>
      <ul class="flex min-w-0 flex-col gap-2">
        <li v-for="persona in offered" :key="persona.item" class="flex min-w-0">
          <button
            type="button"
            class="w-full min-w-0 break-words rounded-lg bg-elevated/40 p-4 text-start font-medium text-highlighted hover:bg-elevated/70 active:bg-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            @click="choose(persona)"
          >
            {{ persona.title }}
          </button>
        </li>
      </ul>
      <UButton color="neutral" variant="ghost" class="self-start" icon="i-material-symbols-arrow-back" :label="$t('persona_picker.action.back')" @click="offered = null" />
    </div>

    <template #footer="{ close }">
      <UButton color="neutral" variant="ghost" :label="$t('common.action.cancel')" @click="close" />
    </template>
  </SettingsDialog>

  <CatalogueGithubDialog v-model:open="githubOpen" :pick="githubPick" :install-path="props.installPath" :before="props.before" @installed="added" />
</template>

<script setup lang="ts">
import { installedCopy, installedPersonas, installedRepositories } from "~/domain/public-plugins";

import type { PersonaPick, PublicPick } from "~/domain/public-plugins";
import type { Catalogue, CatalogueApp, CataloguePublicPlugin, CataloguePublicSource } from "#shared/app-catalogue";

const props = defineProps<{
  // Where a repository is installed, where it is not the catalogue's own route.
  installPath?: string;
  // Run before an install; the reason it could not go on, or null.
  before?: () => Promise<string | null>;
}>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ picked: [persona: PersonaPick] }>();
const { t, locale } = useI18n();

const apps = ref<CatalogueApp[]>([]);
const offered = ref<PersonaPick[] | null>(null);
const refusal = ref("");
const githubOpen = ref(false);
const githubPick = ref<PublicPick | null>(null);
const installed = computed(() => installedRepositories(apps.value));
// The reader's own catalogue, read at each opening; a press waits for it.
let reading: Promise<unknown> = Promise.resolve();

// Unread, nothing stands as installed, and a press goes the install's way.
async function readInstalled(): Promise<void> {
  try {
    apps.value = (await $fetch<Catalogue>("/api/account/app-catalogue")).apps;
  } catch {
    apps.value = [];
  }
}

watch(open, (standing) => {
  if (!standing) return;

  offered.value = null;
  refusal.value = "";
  githubOpen.value = false;
  reading = readInstalled();
}, { immediate: true });

function choose(persona: PersonaPick): void {
  emit("picked", persona);
  open.value = false;
}

// The one persona of an installed plugin is taken as it is; several are asked about.
function offer(app: CatalogueApp): void {
  const personas = installedPersonas(app, locale.value);

  if (personas.length === 0) refusal.value = t("persona_picker.message.none");
  else if (personas.length === 1) choose(personas[0]!);
  else offered.value = personas;
}

async function pick(plugin: CataloguePublicPlugin, source: CataloguePublicSource | null): Promise<void> {
  refusal.value = "";
  await reading;
  if (!open.value || githubOpen.value) return;

  const held = installedCopy(apps.value, plugin.repository);

  if (held !== undefined) {
    offer(held);

    return;
  }

  githubPick.value = { repository: plugin.repository, adult: plugin.adult, report: source?.report ?? null };
  githubOpen.value = true;
}

// An install answered after its dialog was closed is only marked installed.
function added(app: CatalogueApp): void {
  apps.value = [...apps.value.filter((one) => one.id !== app.id), app];
  if (open.value && githubOpen.value) offer(app);
}
</script>
