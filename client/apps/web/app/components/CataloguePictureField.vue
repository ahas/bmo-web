<template>
  <!-- The introduction pictures of a listing being written (docs/web.md, 「App catalogue」): added several at a time,
       each seen small, put in order by its handle and taken off. -->
  <UFormField :label="$t('app_catalogue.label.listing_pictures')" :help="$t('app_catalogue.message.pictures_limit')" :error="refusal === '' ? undefined : $t(refusal)">
    <div class="flex min-w-0 flex-col gap-2">
      <SortableList v-if="pictures.length > 0" :items="pictures" :item-key="(one) => one.key" :item-label="placed" :disabled="props.disabled" list-class="flex flex-col gap-2" :on-move="move">
        <template #item="{ item, index }">
          <div class="flex min-w-0 items-center gap-2">
            <img :src="formPictureSource(item, props.keptAt)" :alt="placed(item)" class="h-12 w-20 shrink-0 rounded-md bg-elevated/60 object-contain" />
            <span class="min-w-0 flex-1 truncate text-sm tabular-nums text-muted">{{ index + 1 }}</span>
            <IconButton :label="$t('common.action.delete')" icon="i-material-symbols-delete-outline" size="sm" :disabled="props.disabled" @click="remove(item.key)" />
          </div>
        </template>
      </SortableList>
      <UButton color="neutral" variant="outline" icon="i-material-symbols-add-photo-alternate-outline" class="self-end" :label="$t('app_catalogue.action.add_pictures')" :disabled="props.disabled || pictures.length >= PICTURES_MOST" @click="chooser?.click()" />
      <input ref="chooser" type="file" :accept="PICTURE_ACCEPT" multiple hidden :aria-label="$t('app_catalogue.action.add_pictures')" @change="add" />
    </div>
  </UFormField>
</template>

<script setup lang="ts">
import { PICTURES_MOST, PICTURE_ACCEPT, chosenBytes } from "~/domain/catalogue-listing";
import { formPictureSource, readPicture } from "~/domain/catalogue-picture-file";

import type { FormPicture } from "~/domain/catalogue-listing";

// `keptAt` gives the address of a picture the listing already holds; `bytes` are the new ones the form holds beside.
const props = defineProps<{ keptAt: (sha256: string) => string; bytes: number; disabled?: boolean }>();
const pictures = defineModel<FormPicture[]>({ required: true });
const { t } = useI18n();
const chooser = useTemplateRef<HTMLInputElement>("chooser");
// The pack's key for why the last file left out was.
const refusal = ref("");

const placed = (picture: FormPicture) => t("app_catalogue.label.picture_place", { place: pictures.value.indexOf(picture) + 1, count: pictures.value.length });

function move(from: number, to: number): void {
  const next = [...pictures.value];

  next.splice(to, 0, ...next.splice(from, 1));
  pictures.value = next;
}

function remove(key: string): void {
  pictures.value = pictures.value.filter((one) => one.key !== key);
  refusal.value = "";
}

async function add(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const files = [...(input.files ?? [])];

  input.value = "";
  refusal.value = "";

  for (const file of files) {
    const read = await readPicture(file, "introduction", { count: pictures.value.length, bytes: props.bytes + chosenBytes(pictures.value) });

    if ("fault" in read) refusal.value = read.fault;
    else {
      pictures.value = [...pictures.value, read.picture];
      // The model reads the new list once the parent has drawn it, which the next file is checked against.
      await nextTick();
    }
  }
}
</script>
