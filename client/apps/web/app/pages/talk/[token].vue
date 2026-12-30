<template>
  <!-- A talk of several by its participation link, opened with no sign-in (docs/web.md, 「The talk of several」). -->
  <LinkedTalk v-slot="{ state, join, end, sat }" :mine="mine" @stopped="check()">
    <UAlert v-if="found === 'closed'" color="warning" variant="subtle" :description="$t('room.message.talk_link_gone')" />
    <UAlert v-else-if="found === 'over'" color="warning" variant="subtle" :description="$t('room.error.talk_over')" />

    <template v-else-if="found === 'open'">
      <p v-if="sat" role="status">{{ $t("room.message.talk_left") }}</p>

      <!-- One who keeps their server's address in this browser goes there by one press. -->
      <template v-if="kept !== null">
        <div class="flex flex-col gap-2" data-kept-server>
          <p class="text-sm break-all text-muted">{{ kept }}</p>
          <div class="flex flex-wrap justify-end gap-2">
            <UButton color="neutral" variant="ghost" :label="$t('room.action.talk_forget')" @click="forget()" />
            <UButton color="primary" variant="soft" :label="$t('room.action.talk_mine')" :loading="moving === 'kept'" :disabled="moving !== null" @click="void go('kept', kept, end)" />
          </div>
          <TalkServerOutcome v-if="outcome?.from === 'kept'" :found="outcome.found" @anyway="goThere($event, end)" />
        </div>
        <USeparator />
      </template>

      <UForm :state="form" class="flex flex-col gap-4" @submit="join({ how: 'link', token, name: form.name.trim() })">
        <UFormField :label="$t('room.label.talk_name')" name="name" required>
          <UInput v-model="form.name" class="w-full" maxlength="40" autocomplete="name" />
        </UFormField>
        <UButton type="submit" class="self-start" icon="i-material-symbols-graphic-eq" :label="$t('room.action.talk_join')" :loading="state.stage === 'joining'" :disabled="form.name.trim() === ''" />
      </UForm>

      <!-- One with a server of their own goes there and sits by their own account. -->
      <UCollapsible>
        <UButton color="neutral" variant="ghost" trailing-icon="i-material-symbols-keyboard-arrow-down" :label="$t('room.action.talk_server')" />
        <template #content>
          <div class="flex flex-col gap-4 pt-2">
            <template v-if="registrable">
              <UButton color="neutral" variant="soft" class="self-end" :label="$t('room.action.talk_open_registered')" @click="openRegistered(end)" />
              <p v-if="notOpened" class="text-sm text-muted" role="status">{{ $t("room.message.talk_not_opened") }}</p>
            </template>
            <UForm :state="form" class="flex flex-col gap-3" @submit="void go('typed', form.server, end)">
              <UFormField :label="$t('room.label.talk_server_address')" name="server">
                <UInput v-model="form.server" class="w-full" type="text" inputmode="url" autocapitalize="off" spellcheck="false" />
              </UFormField>
              <UCheckbox v-model="form.keep" :label="$t('room.label.talk_keep_address')" :description="$t('room.message.talk_address_readable')" />
              <TalkServerOutcome v-if="outcome?.from === 'typed'" :found="outcome.found" @anyway="goThere($event, end)" />
              <UButton type="submit" color="neutral" variant="soft" class="self-end" :label="$t('room.action.talk_move')" :loading="moving === 'typed'" :disabled="moving !== null || form.server.trim() === ''" />
            </UForm>
          </div>
        </template>
      </UCollapsible>
    </template>

    <TalkCheckNotice v-else :stage="stage" :asking="asking" :unchecked="$t('room.message.talk_link_unchecked')" @check="check()" />
  </LinkedTalk>
</template>

<script setup lang="ts">
import { watchAppOpening } from "~/domain/app-opening";
import { canRegisterTalkLinks, findOwnServer, forgetOwnServer, keepOwnServer, keptOwnServer } from "~/domain/own-server";
import { askTalkLink, useTalkCheck } from "~/domain/talk-check";
import { appUrl } from "~/domain/urls";
import { TALK_SCHEME, TALK_TOKEN } from "#shared/talk-link";

import type { OwnServer } from "~/domain/own-server";
import type { TalkSeating } from "~/domain/talk-desk";

definePageMeta({ layout: false });

const route = useRoute();
const { user } = useUserSession();

const token = String(route.params.token);
const mine = (seating: TalkSeating) => seating.how === "link" && seating.token === token;

// An address that names no token gets no refusal code, so it is closed without asking.
const { stage, found, asking, check } = useTalkCheck(async (signal) => (TALK_TOKEN.test(token) ? askTalkLink(appUrl(`/api/talk-links/${token}`), { signal }) : "closed"));

const form = reactive({ name: "", server: "", keep: false });
const kept = ref<string | null>(null);
const registrable = ref(false);
const notOpened = ref(false);
// Which of the two ways is asking a server, and what the last asking found where it did not lead there.
const moving = ref<"kept" | "typed" | null>(null);
const outcome = ref<{ from: "kept" | "typed"; found: Exclude<OwnServer, { state: "ready" }> } | null>(null);
let endWatch: (() => void) | undefined;

onMounted(() => {
  form.name = user.value?.name ?? "";
  kept.value = keptOwnServer();
  registrable.value = canRegisterTalkLinks();
  check();
});
onBeforeUnmount(() => endWatch?.());

// This link as another server is handed it.
const here = () => `${window.location.origin}${appUrl(`/talk/${token}`)}`;

// A talk standing here ends first, so nobody sits twice.
function goThere(base: string, end: () => void): void {
  end();
  window.location.assign(`${base}talk/move?link=${encodeURIComponent(here())}`);
}

// Nobody is sent to a server that has not said it can join.
async function go(from: "kept" | "typed", address: string, end: () => void): Promise<void> {
  moving.value = from;
  outcome.value = null;

  const found = await findOwnServer(address);

  moving.value = null;

  if (found.state !== "ready") {
    outcome.value = { from, found };

    return;
  }

  if (from === "typed" && form.keep) keepOwnServer(found.base);
  goThere(found.base, end);
}

function forget(): void {
  forgetOwnServer();
  kept.value = null;
  outcome.value = null;
}

function openRegistered(end: () => void): void {
  notOpened.value = false;
  endWatch?.();
  endWatch = watchAppOpening(() => (notOpened.value = true));
  end();
  window.location.assign(`${TALK_SCHEME}:${here()}`);
}
</script>
