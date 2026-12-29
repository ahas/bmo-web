<template>
  <!-- The start guide's first making step (docs/web.md, 「The start guide」): the name the supervisor is called by and
       its picture, set under the name it will be registered by. -->
  <div class="flex flex-col gap-4">
    <UFormField :label="$t('guide.label.name')" name="name">
      <UInput v-model="name" class="w-full" maxlength="200" :aria-label="$t('guide.label.name')" />
    </UFormField>
    <PictureSetting v-if="registration !== null" v-model:holding="holding" kind="agent" :subject="registration" :avatar="face" @changed="(picture: File | null) => emit('pictured', picture)" />
  </div>
</template>

<script setup lang="ts">
import type { AvatarProps } from "@nuxt/ui";

defineProps<{ registration: string | null; face: AvatarProps }>();

const name = defineModel<string>("name", { required: true });
const holding = defineModel<boolean>("holding", { required: true });
const emit = defineEmits<{ pictured: [picture: File | null] }>();
</script>
