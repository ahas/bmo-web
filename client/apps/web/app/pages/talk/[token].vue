<template>
  <!-- A talk of several reached from outside its room (docs/web.md, 「The talk of several」): by a participation link,
       opened with no sign-in, or at `/talk/move`, by the code another server's link gave. Like the join page, it stands
       on no shell. -->
  <div class="relative flex flex-col overflow-y-auto bg-default text-default" :style="{ top: 'var(--bmo-screen-top)', height: 'var(--bmo-screen)' }">
    <RoomGroupStage
      v-if="on"
      v-model:open="standing"
      :look="look"
      :shrinkable="false"
      :title="$t('room.action.live_talk')"
      :state="state"
      :avatars="avatars"
      :faces="faces"
      :lines="[]"
      :invitable="false"
      :link="null"
      @look="choose"
      @leave="leave"
      @change="change"
    />
    <EmptyState v-if="on && look === 'strip'" class="m-auto p-4" :text="$t('room.status.talk_no_lines')" />

    <UCard v-if="!on" class="m-auto w-[calc(100%-2rem)] max-w-md">
      <template #header>
        <h1 class="text-xl font-semibold text-highlighted">{{ $t("room.action.live_talk") }}</h1>
      </template>

      <UAlert v-if="closed" color="warning" variant="subtle" :description="$t('room.message.talk_link_gone')" />

      <div v-else class="flex flex-col gap-4">
        <p v-if="sat" role="status">{{ $t("room.message.talk_left") }}</p>
        <UForm :state="form" class="flex flex-col gap-4" @submit="enter">
          <UFormField v-if="!moving" :label="$t('room.label.talk_name')" name="name" required>
            <UInput v-model="form.name" class="w-full" maxlength="40" autocomplete="name" :disabled="!ready" />
          </UFormField>
          <UButton
            type="submit"
            class="self-start"
            icon="i-material-symbols-graphic-eq"
            :label="$t('room.action.talk_join')"
            :loading="state.stage === 'joining'"
            :disabled="moving ? code === '' : form.name.trim() === ''"
          />
        </UForm>

        <!-- One with a server of their own takes a code there and sits by their own account. -->
        <UCollapsible v-if="!moving">
          <UButton color="neutral" variant="ghost" trailing-icon="i-material-symbols-keyboard-arrow-down" :label="$t('room.action.talk_server')" />
          <template #content>
            <UForm :state="form" class="flex flex-col gap-2 pt-2" @submit="move">
              <UFormField :label="$t('room.label.talk_server_address')" name="server">
                <UInput v-model="form.server" class="w-full" type="url" placeholder="https://" />
              </UFormField>
              <UButton type="submit" color="neutral" variant="soft" class="self-start" :label="$t('room.action.talk_move')" :disabled="form.server.trim() === ''" />
            </UForm>
          </template>
        </UCollapsible>
      </div>
    </UCard>
  </div>
</template>

<script setup lang="ts">
import { failureText } from "bmo-ui/app/domain/errors";
import { useIsland } from "bmo-ui/app/domain/island";

import { useTalkAsk } from "~/domain/talk-ask";
import { useTalkScreen } from "~/domain/talk-desk";
import { useTalkLook } from "~/domain/group-talk-view";
import { appUrl } from "~/domain/urls";

import type { GroupTalkState, SeatChange } from "~/domain/group-talk-room";
import type { AvatarIndex } from "~/domain/avatars";

definePageMeta({ layout: false });

const { t } = useI18n();
const route = useRoute();
const { user } = useUserSession();
const island = useIsland(t);

const token = String(route.params.token);
const moving = token === "move";
const code = typeof route.query.code === "string" ? route.query.code : "";

// The console holds the talk, which goes on as this page is left.
const { desk, here, standing: atDesk } = useTalkScreen((talk) => talk.kind === "group" && (moving ? talk.seating.how === "move" && talk.seating.code === code : talk.seating.how === "link" && talk.seating.token === token));
const state = computed<GroupTalkState>(() => {
  const talk = here.value?.kind === "group" ? here.value : null;

  return talk?.engine ?? { stage: talk === null ? "off" : "joining", uneven: false, seat: null, talk: null, speaking: new Set() };
});
const { look, choose } = useTalkLook(() => user.value?.id ?? null);

const on = computed(() => state.value.stage !== "off" && state.value.stage !== "joining");
// The talk is the page: there is nowhere to shrink it to.
const standing = computed({ get: () => on.value, set: () => {} });
// Seats wear their letters: a link gives no one's photo.
const avatars: AvatarIndex = new Map();
const faces = new Map<number, number>();

const sat = ref(false);
watch(on, (stands) => (sat.value ||= stands));

const { error } = useFetch(`/api/talk-links/${token}`, { key: `talk-link:${token}`, server: false, immediate: !moving });
const closed = computed(() => !moving && error.value !== undefined && error.value !== null);

const form = reactive({ name: "", server: "" });

// Words typed before the page is live would be wiped as it comes alive.
const ready = ref(false);
onMounted(() => {
  form.name = user.value?.name ?? "";
  ready.value = true;
});
useHead({ title: () => t("room.action.live_talk") });

const ask = useTalkAsk(t);

function enter(): void {
  if (here.value === null) ask(atDesk.value, sit);
}

function sit(): void {
  desk.start({
    kind: "group",
    chatId: null,
    returnTo: route.fullPath,
    name: t("room.action.live_talk"),
    // A member's room shows the talk's lines from here on; `sentAt` counts seconds.
    since: Math.floor(Date.now() / 1000),
    seating: moving ? { how: "move", code } : { how: "link", token, name: form.name.trim() }
  });
}

function leave(): void {
  if (here.value !== null) desk.end();
}

function change(seat: number, next: SeatChange): void {
  desk.acts("group")?.change(seat, next);
}

async function move(): Promise<void> {
  const base = URL.parse(`${form.server.trim().replace(/\/+$/, "")}/`);

  if (base === null || !["http:", "https:"].includes(base.protocol)) {
    void island.fail(new Error("address"), t("room.error.talk_server_address"));

    return;
  }

  try {
    const taken = await $fetch<{ code: string }>(appUrl(`/api/talk-links/${token}/moves`), { method: "POST" });
    const there = new URL("talk/move", base);

    there.searchParams.set("code", taken.code);
    // Ended first: this talk goes on the other server, so leaving is not asked about.
    leave();
    window.location.assign(there);
  } catch (failed) {
    void island.fail(failed, failureText(failed, t("room.error.live_unavailable")));
  }
}
</script>
