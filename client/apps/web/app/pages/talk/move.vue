<template>
  <!-- A talk of another server joined from this one, by its link or by the code that server gave (docs/web.md, 「The
       talk of several」). Nothing is asked of that server until the person presses to join. -->
  <LinkedTalk v-slot="{ state, join }" :mine="mine" @started="started">
    <form v-if="code === '' && link === null" class="flex flex-col gap-4" @submit.prevent="paste()">
      <UFormField :label="$t('room.label.talk_link')" name="link" :error="unread ? $t('room.error.talk_link_unread') : undefined">
        <UInput v-model="pasted" class="w-full" type="text" inputmode="url" autocapitalize="off" spellcheck="false" :disabled="!ready" />
      </UFormField>
      <UButton type="submit" class="self-end" :label="$t('room.action.talk_open_link')" :disabled="pasted.trim() === ''" />
    </form>

    <template v-else>
      <dl class="flex flex-col gap-2">
        <div v-if="link !== null">
          <dt class="text-sm text-muted">{{ $t("room.label.talk_link_server") }}</dt>
          <dd class="break-all text-highlighted">{{ link.host }}</dd>
        </div>
        <div>
          <dt class="text-sm text-muted">{{ $t("room.label.talk_account") }}</dt>
          <dd class="break-words text-highlighted">{{ user?.fullName || user?.name }}</dd>
        </div>
      </dl>
      <p class="text-sm text-muted">{{ $t("room.message.talk_discloses") }}</p>

      <template v-if="standing !== 'checking' && standing !== 'ready'">
        <UAlert color="warning" variant="subtle" :description="$t(BLOCKED[standing])" data-talk-blocked />
        <UButton v-if="standing === 'down'" color="neutral" variant="soft" class="self-end" :label="$t('room.action.talk_check_again')" @click="void check()" />
      </template>
      <p v-if="used && state.stage === 'off'" class="text-sm text-muted" role="status">{{ $t("room.message.talk_code_used") }}</p>

      <div class="flex flex-wrap justify-end gap-2">
        <UButton v-if="link !== null" color="neutral" variant="ghost" :label="$t('room.action.talk_guest')" :to="link.link" external />
        <UButton
          icon="i-material-symbols-graphic-eq"
          :label="$t('room.action.talk_join')"
          :loading="state.stage === 'joining'"
          :disabled="standing !== 'ready' || used"
          @click="enter(join)"
        />
      </div>

      <UButton v-if="offered" color="neutral" variant="link" class="self-end" :label="$t('room.action.talk_register')" @click="register()" />
    </template>
  </LinkedTalk>
</template>

<script setup lang="ts">
import { useIsland } from "bmo-ui/app/domain/island";

import { canRegisterTalkLinks, registerTalkLinks, talkLinksRegistered } from "~/domain/own-server";
import { ensureSectionAccess } from "~/domain/section-access";
import { appUrl } from "~/domain/urls";
import { mayWrite } from "#shared/sections";
import { talkLinkIn } from "#shared/talk-link";

import type { TalkSeating } from "~/domain/talk-desk";

// Every signed-in login joins from here, whatever it may open otherwise; the server judges the joining.
definePageMeta({ layout: false, everyLogin: true });

const BLOCKED = { off: "room.error.talk_server_off", down: "room.error.talk_server_down", denied: "room.error.talk_rooms_denied" } as const;

const { t } = useI18n();
const route = useRoute();
const { user } = useUserSession();
const island = useIsland(t);

// The code another server's page gave stands in place of a link.
const code = typeof route.query.code === "string" ? route.query.code : "";

// Where a link is handed in: by the registered scheme, or by what another app shared.
const handed = ["link", "url", "text", "title"].map((name) => route.query[name]).filter((words) => typeof words === "string" && words !== "");
const link = shallowRef(handed.map((words) => talkLinkIn(words as string)).find((found) => found !== null) ?? null);
const pasted = ref("");
const unread = ref(link.value === null && handed.length > 0);

const standing = ref<"checking" | "ready" | "off" | "down" | "denied">("checking");
const offered = ref(false);
// Words typed before the page is live would be wiped as it comes alive.
const ready = ref(false);
// A code another page gave joins once: these have been sent.
const sent = useState<string[]>("talk-codes-sent", () => []);
const used = computed(() => code !== "" && sent.value.includes(code));

onMounted(() => {
  ready.value = true;
  offered.value = canRegisterTalkLinks() && !talkLinksRegistered();
  stayOrGo();
  void check();
});

// This server's own link is joined at its own page.
function stayOrGo(): void {
  if (link.value?.base === `${window.location.origin}${appUrl("/")}`) void navigateTo(`/talk/${link.value.token}`, { replace: true });
}

function paste(): void {
  link.value = talkLinkIn(pasted.value);
  unread.value = link.value === null;
  if (link.value === null) return;

  // Kept in the address, so that coming back finds the link and its talk.
  void navigateTo({ query: { link: link.value.link } }, { replace: true });
  stayOrGo();
}

async function check(): Promise<void> {
  standing.value = "checking";

  try {
    const [{ connection }, access] = await Promise.all([$fetch<{ connection: "on" | "off" | "down" }>("/api/talk-ready"), ensureSectionAccess()]);

    if (!mayWrite(access, "rooms")) standing.value = "denied";
    else standing.value = connection === "on" ? "ready" : connection;
  } catch {
    standing.value = "down";
  }
}

function mine(seating: TalkSeating): boolean {
  if (code !== "") return seating.how === "move" && seating.code === code;

  return seating.how === "move-link" && seating.link.link === link.value?.link;
}

function enter(join: (seating: TalkSeating) => void): void {
  if (link.value === null) join({ how: "move", code });
  else join({ how: "move-link", link: link.value });
}

function started(): void {
  if (code !== "") sent.value = [...sent.value, code];
}

function register(): void {
  try {
    registerTalkLinks();
    offered.value = false;
  } catch (error) {
    void island.fail(error, t("room.error.talk_links_register"));
  }
}
</script>
