<template>
  <!-- Carries the console's live talk outside its pages (docs/web.md, 「Live talk」): nothing is drawn. -->
</template>

<script setup lang="ts">
import { useTalkHost } from "~/domain/talk-host";

const { t } = useI18n();

useTalkHost(t);
</script>
