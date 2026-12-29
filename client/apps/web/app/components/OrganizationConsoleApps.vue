<template>
  <!-- The apps units bring to the console, switched off and on for the whole deployment (docs/web.md, 「System and
       organisation」, the apps tab with the platform chosen): a row to an app, those switched off first; switching one
       off is asked first as a step the row grows, switching one on is saved as it is made. -->
  <SettingsGroup>
    <ContentSkeleton v-if="apps === null && failure === ''" :rows="3" listClass="flex flex-col divide-y divide-default" :label="$t('apps.status.loading')">
      <div class="flex items-center gap-3 py-3">
        <SkeletonLine width="w-5" />
        <SkeletonLine width="w-1/3" />
      </div>
    </ContentSkeleton>

    <FailedRead v-else-if="apps === null" class="py-3" :message="failure" :reading="reading" @retry="void read()" />

    <EmptyState v-else-if="apps.length === 0" class="py-3" :text="$t('apps.label.console_none')" />

    <MovingList v-else tag="div" class="flex flex-col divide-y divide-default">
      <div v-for="app in shown" :key="app.service" :data-app-row="app.service">
        <div class="flex items-center gap-3 py-3">
          <UIcon :name="app.icon" class="size-5 shrink-0 text-muted" />
          <div class="flex min-w-0 grow flex-col">
            <span class="break-words text-sm text-highlighted">{{ nameOf(app) }}</span>
            <span class="text-sm text-muted">{{ app.on ? $t("apps.label.console_on") : $t("apps.label.console_off") }}</span>
          </div>
          <USwitch :model-value="app.on" :aria-label="nameOf(app)" :loading="busy === app.service" :disabled="busy !== null" data-app-switch @update:model-value="(on: boolean) => void (on ? turnOn(app) : ask(app))" />
        </div>

        <p v-if="refusals[app.service]" role="alert" class="pb-3 text-sm text-error">{{ refusals[app.service] }}</p>

        <div v-if="asking === app.service" role="group" :aria-label="$t('apps.title.console_off', { app: nameOf(app) })" class="mb-3 flex flex-col gap-2 border-s-2 border-error ps-3 text-sm">
          <p class="break-keep break-words text-highlighted">{{ $t("apps.title.console_off", { app: nameOf(app) }) }}</p>
          <p class="whitespace-pre-line break-keep break-words text-toned">{{ $t("apps.message.console_off") }}</p>
          <div v-if="stoppingWith(app).length > 0" class="flex flex-col text-toned">
            <p class="text-highlighted">{{ $t("apps.label.console_also") }}</p>
            <ul class="list-disc ps-5">
              <li v-for="line in stoppingWith(app)" :key="line" class="break-keep break-words">{{ line }}</li>
            </ul>
          </div>
          <div class="flex flex-wrap items-center justify-end gap-2">
            <UButton color="neutral" variant="ghost" :label="$t('common.action.cancel')" :disabled="busy !== null" data-app-off-cancel @click="void cancel(app)" />
            <UButton color="error" :label="$t('apps.action.console_off')" :loading="busy === app.service" :disabled="busy !== null" @click="void turnOff(app)" />
          </div>
        </div>
      </div>
    </MovingList>
  </SettingsGroup>
</template>

<script setup lang="ts">
import { failureText } from "bmo-ui/app/domain/errors";

import { appRowControl } from "~/domain/apps";

import type { ConsoleApp, ConsoleAppWords, ConsoleApps } from "#shared/console-apps";

const { t, locale } = useI18n();

const apps = ref<ConsoleApp[] | null>(null);
const failure = ref("");
const reading = ref(false);
const busy = ref<string | null>(null);
// The refusals said under their rows, by the app's service.
const refusals = ref<Record<string, string>>({});
// The app whose switching off is being asked.
const asking = ref<string | null>(null);

const nameOf = (app: { service: string; names: ConsoleAppWords }): string => app.names[locale.value] ?? app.service;
const shown = computed(() => (apps.value ?? []).toSorted((one, other) => Number(one.on) - Number(other.on) || nameOf(one).localeCompare(nameOf(other), locale.value)));

// What stops working beside the app itself, a line to each kind it has.
function stoppingWith(app: ConsoleApp): string[] {
  const panels = app.panels.map((titles) => titles[locale.value] ?? nameOf(app));

  return [
    ...(app.callers.length > 0 ? [t("apps.label.console_callers", { names: app.callers.map(nameOf).join(" · ") })] : []),
    ...(panels.length > 0 ? [t("apps.label.console_panels", { names: panels.join(" · ") })] : []),
    ...(app.translator ? [t("apps.label.console_translator")] : []),
    ...(app.shares ? [t("apps.label.console_shares")] : [])
  ];
}

async function read(): Promise<void> {
  reading.value = true;

  try {
    apps.value = (await $fetch<ConsoleApps>("/api/organization/platform/console-apps")).apps;
    failure.value = "";
  } catch (error) {
    if (apps.value === null) failure.value = failureText(error, t("apps.error.read_failed"));
  } finally {
    reading.value = false;
  }
}

onMounted(() => void read());

// One switch saved, its refusal said under the app's row, and the rows read again.
async function save(app: ConsoleApp, on: boolean): Promise<void> {
  const path: string = `/api/organization/platform/console-apps/${app.service}`;

  busy.value = app.service;
  refusals.value = { ...refusals.value, [app.service]: "" };

  try {
    await $fetch(path, { method: "PUT", body: { on } });
  } catch (error) {
    refusals.value = { ...refusals.value, [app.service]: failureText(error, t("apps.error.failed")) };
  } finally {
    await read();
    busy.value = null;
  }

  // The row may have moved between the groups, so the keyboard's place is handed back to its switch.
  await nextTick();
  appRowControl(app.service, "data-app-switch")?.focus();
}

async function turnOn(app: ConsoleApp): Promise<void> {
  await save(app, true);
}

async function ask(app: ConsoleApp): Promise<void> {
  refusals.value = { ...refusals.value, [app.service]: "" };
  asking.value = app.service;
  await nextTick();
  appRowControl(app.service, "data-app-off-cancel")?.focus();
}

async function cancel(app: ConsoleApp): Promise<void> {
  asking.value = null;
  await nextTick();
  appRowControl(app.service, "data-app-switch")?.focus();
}

async function turnOff(app: ConsoleApp): Promise<void> {
  asking.value = null;
  await save(app, false);
}
</script>
