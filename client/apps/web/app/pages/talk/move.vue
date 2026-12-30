<template>
  <!-- A talk of another server joined from this one, by its link or by the code that server gave (docs/web.md, 「The
       talk of several」). Nothing is asked of that server until the person presses to join. -->
  <LinkedTalk v-slot="{ state, join }" :mine="mine" @started="started" @stopped="recheck()">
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

      <!-- One notice at a time, this server's own first. -->
      <TalkCheckNotice v-if="ownStage !== 'settled'" :stage="ownStage" :asking="ownAsking" :unchecked="$t('room.error.talk_server_down')" @check="checkOwn()" />
      <UAlert v-else-if="own === 'off' || own === 'denied'" color="warning" variant="subtle" :description="$t(BLOCKED[own])" data-talk-blocked />
      <TalkCheckNotice v-else-if="theirStage === 'checking' || theirStage === 'unchecked'" :stage="theirStage" :asking="theirAsking" :unchecked="$t('room.message.talk_link_unchecked')" @check="checkTheirs()" />
      <UAlert v-else-if="ended !== null" color="warning" variant="subtle" :description="$t(ended)" />
      <p v-if="used && state.stage === 'off'" class="text-sm text-muted" role="status">{{ $t("room.message.talk_code_used") }}</p>

      <div v-if="ended === null" class="flex flex-wrap justify-end gap-2">
        <UButton v-if="link !== null" color="neutral" variant="ghost" :label="$t('room.action.talk_guest')" :to="link.link" external />
        <UButton
          icon="i-material-symbols-graphic-eq"
          :label="$t('room.action.talk_join')"
          :loading="state.stage === 'joining'"
          :disabled="!joinable"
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
import { askTalkLink, useTalkCheck } from "~/domain/talk-check";
import { appUrl } from "~/domain/urls";
import { mayWrite } from "#shared/sections";
import { talkLinkIn } from "#shared/talk-link";

import type { TalkSeating } from "~/domain/talk-desk";

// Every signed-in login joins from here, whatever it may open otherwise; the server judges the joining.
definePageMeta({ layout: false, everyLogin: true });

const BLOCKED = { off: "room.error.talk_server_off", denied: "room.error.talk_rooms_denied" } as const;
const ENDED = { closed: "room.message.talk_link_gone", over: "room.error.talk_over" } as const;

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
  checkOwn();
});

// Whether this server can join another's talk.
const { stage: ownStage, found: own, asking: ownAsking, check: checkOwn } = useTalkCheck(async (signal) => {
  const [{ connection }, access] = await Promise.all([$fetch<{ connection: "on" | "off" | "down" }>("/api/talk-ready", { signal }), ensureSectionAccess()]);

  if (!mayWrite(access, "rooms")) return "denied";
  if (connection === "down") throw new Error("this server's connection to others is down");

  return connection === "on" ? "ready" : "off";
});

// How the link stands at its own server, asked only once a press has ended: until then nothing is sent there.
const { stage: theirStage, found: theirs, asking: theirAsking, check: checkTheirs } = useTalkCheck((signal) => {
  const { base, token } = link.value!;

  return askTalkLink(`${base}api/talk-links/${token}`, { signal, credentials: "omit", referrerPolicy: "no-referrer" });
});

const ended = computed(() => (theirs.value === "closed" || theirs.value === "over" ? ENDED[theirs.value] : null));
const joinable = computed(() => own.value === "ready" && !used.value && (theirStage.value === "idle" || theirs.value === "open"));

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

function recheck(): void {
  checkOwn();
  if (link.value !== null) checkTheirs();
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
