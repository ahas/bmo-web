<template>
  <!-- Another server's talk links opened on this one, asked of the browser before any link arrives (docs/web.md, 「The
       talk of several」). A browser that cannot be asked shows no row. -->
  <SettingsGroup v-if="registrable">
    <SettingsRow :label="$t('room.label.talk_links')" :description="$t(asked ? 'room.message.talk_links_asked' : 'room.message.talk_links_help')">
      <UButton color="neutral" variant="outline" :label="$t('room.action.talk_links_register')" @click="register()" />
    </SettingsRow>
  </SettingsGroup>
</template>

<script setup lang="ts">
import { useIsland } from "bmo-ui/app/domain/island";

import { canRegisterTalkLinks, registerTalkLinks, talkLinksRegistered } from "~/domain/own-server";

const { t } = useI18n();
const island = useIsland(t);
const registrable = ref(false);
const asked = ref(false);

onMounted(() => {
  registrable.value = canRegisterTalkLinks();
  asked.value = talkLinksRegistered();
});

function register(): void {
  try {
    registerTalkLinks();
    asked.value = true;
  } catch (error) {
    void island.fail(error, t("room.error.talk_links_register"));
  }
}
</script>
