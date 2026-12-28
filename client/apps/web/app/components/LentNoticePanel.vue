<template>
  <!-- Keyed by its name, so another source's panel starts from its own reads. -->
  <NoticePanel :key="props.source.name" :place="place" :source="props.source" @opened="close" />
</template>

<script setup lang="ts">
import { SIDE_PLACE } from "~/domain/side-lend";

import type { NoticeSource } from "~/domain/source-notices";

const props = defineProps<{ source: NoticeSource }>();
const place = inject(SIDE_PLACE, "aside");
// The drawer the panel stands in on a narrow screen.
const todoOpen = useState<boolean>("todo-open", () => false);

function close(): void {
  if (place === "drawer") todoOpen.value = false;
}
</script>
