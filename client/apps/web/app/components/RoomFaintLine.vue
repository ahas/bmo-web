<template>
  <div
    ref="root"
    data-faint
    class="flex flex-wrap justify-center gap-3 text-sm leading-(--chat-meta-line) text-muted"
    :class="props.inside ? 'py-1' : 'px-(--chat-choose-room) py-[calc(var(--chat-message-gap)/4)]'"
  >
    <!-- The one faint run of words that stands between the rows in no bubble (docs/web.md, 「Live talk」). -->
    <slot />
  </div>
</template>

<script setup lang="ts">
const props = withDefaults(defineProps<{ inside?: boolean }>(), { inside: false });
const root = useTemplateRef<HTMLElement>("root");

defineExpose({ element: root });
</script>
