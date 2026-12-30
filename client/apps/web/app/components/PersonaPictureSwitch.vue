<template>
  <!-- The offer to wear a persona's picture as the profile photo (docs/web.md, 「Profile photos」): the picture beside a
       switch that stands off until the reader turns it on. -->
  <div class="flex min-w-0 items-center gap-3">
    <img :src="props.src" alt="" class="size-10 shrink-0 rounded-full bg-white object-contain" />
    <USwitch v-model="wear" class="min-w-0" :label="$t('supervisor_choices.label.wear_picture')" :disabled="props.disabled" />
  </div>
</template>

<script setup lang="ts">
const props = defineProps<{ src: string; disabled?: boolean }>();
const wear = defineModel<boolean>({ required: true });
</script>
