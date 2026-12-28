<!-- A folder's name and colour, for a new folder and for one that stands. A default folder left without a name keeps
     the language's own word for it, which the empty field shows. -->
<template>
  <SettingsDialog :key="openings" v-model:open="open" :title="form?.title ?? ''" :dirty="changes">
    <form :id="formId" class="flex min-w-0 flex-col gap-3" @submit.prevent="save">
      <UFormField :label="$t('common.label.name')" name="name" :required="form?.fallback === undefined">
        <UInput v-model="name" class="w-full" :maxlength="NAME_MOST" :placeholder="form?.fallback" autofocus />
      </UFormField>
      <UFormField :label="$t('screens.label.folder_colour')" name="colour">
        <div role="radiogroup" :aria-label="$t('screens.label.folder_colour')" class="flex flex-wrap gap-2">
          <button
            v-for="one in FOLDER_COLOURS"
            :key="one"
            type="button"
            role="radio"
            :aria-checked="colour === one"
            :aria-label="$t(`screens.label.folder_colour_${one}`)"
            :data-tooltip="$t(`screens.label.folder_colour_${one}`)"
            class="flex size-8 items-center justify-center rounded-full hover:bg-elevated active:bg-accented focus-inset"
            :class="colour === one ? 'ring-2 ring-primary' : ''"
            @click="colour = one"
          >
            <span class="size-5 rounded-full" :class="FOLDER_SWATCHES[one]" />
          </button>
        </div>
      </UFormField>
    </form>

    <template #footer="{ close }">
      <UButton :label="$t('common.action.cancel')" color="neutral" variant="ghost" @click="close()" />
      <UButton type="submit" :form="formId" :label="$t('common.action.save')" :disabled="!savable" />
    </template>
  </SettingsDialog>
</template>

<script setup lang="ts">
import { useOpenedWith } from "bmo-ui/app/domain/form-save";
import { useOpenings } from "bmo-ui/app/domain/openings";

import { FOLDER_COLOURS, NAME_MOST } from "#shared/sidebar-layout";

import { FOLDER_SWATCHES } from "~/domain/folder-colours";

import type { FolderColour } from "#shared/sidebar-layout";
import type { AskedFolder } from "~/domain/folder-dialog";

// What is asked for; the dialog is closed while nothing is.
const asked = defineModel<AskedFolder | null>("asked", { required: true });

// What it was last opened on, so it keeps its words while it closes.
const form = shallowRef(asked.value);
const formId = useId();
const name = ref("");
const colour = ref<FolderColour | null>("sky");

const open = computed<boolean>({
  get: () => asked.value !== null,
  set: (standing) => {
    if (!standing) asked.value = null;
  }
});
const openings = useOpenings(() => open.value);
const changes = useOpenedWith(() => [name.value, colour.value], { open });

// A new folder is saved once it has a name; one that stands, once something of it differs.
const savable = computed(() => {
  if (asked.value === null) return false;
  if (asked.value.fallback === undefined && name.value.trim() === "") return false;

  return !asked.value.stands || changes.dirty.value;
});

function save(): void {
  const saving = asked.value;

  if (saving === null || !savable.value) return;

  asked.value = null;
  saving.save(name.value.trim() === "" ? null : name.value.trim(), colour.value);
}

watch(
  asked,
  (opened) => {
    if (opened === null) return;

    form.value = opened;
    name.value = opened.name ?? "";
    colour.value = opened.colour;
  },
  { immediate: true }
);
</script>
