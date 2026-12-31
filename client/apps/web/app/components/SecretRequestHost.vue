<template>
  <!-- The secret form every screen shares (docs/web.md, the secret store section): opened by an agent's request, carried by an
       address or pressed in a room, and by a room's composer. Its save is handed to whoever opened it. -->
  <SecretForm
    v-if="reader !== null"
    v-model:open="open"
    :ask="state.ask"
    :kinds="kinds ?? []"
    :secrets="secrets ?? []"
    @saved="onSaved"
    @kind-added="onKindAdded"
  />
</template>

<script setup lang="ts">
import { failureText } from "bmo-ui/app/domain/errors";
import { useIsland } from "bmo-ui/app/domain/island";

import { useAdministrator, useSignedUser } from "~/domain/access";
import { useWindowAsk, type WindowAsk } from "~/domain/asked-window";
import { askSecret, useSecretForm, useSecretLists, useSecretSaved } from "~/domain/secret-form";
import { requestRefusalOf, secretRequestOf } from "#shared/secret-kinds";

import type { SecretKind } from "#shared/secret-kinds";
import type { KeptSecret } from "#shared/types";

const { t } = useI18n();
const island = useIsland(t);
const route = useRoute();
const administrator = useAdministrator();
const reader = useSignedUser();
const state = useSecretForm();
const saved = useSecretSaved();
const { kinds, secrets, read } = useSecretLists();

const open = computed({
  get: () => state.value.open,
  set: (standing: boolean) => {
    state.value = { ...state.value, open: standing };
  }
});

// The lists the form reads are read again at each opening, so a kind added elsewhere is offered.
watch(
  () => state.value.open,
  async (opened) => {
    if (!opened) return;

    try {
      await read();
    } catch (error) {
      island.say({ title: failureText(error, t("secrets.error.kinds_read_failed")), tone: "warning" });
    }
  }
);

function onSaved(kept: KeptSecret, kind: string): void {
  secrets.value = [...(secrets.value ?? []).filter((secret) => secret.name !== kept.name), kept];
  saved.value = { target: state.value.target, handed: { name: kept.name, kind }, at: Date.now() };
}

function onKindAdded(kind: SecretKind): void {
  kinds.value = [...(kinds.value ?? []), kind];
}

// The room a screen stands for, where it stands for one: a request answered over it is answered in that room.
function roomOfRoute(): string | null {
  const room = route.params.chatId;

  return typeof room === "string" && room !== "" ? room : null;
}

// An address carrying `?secret=` opens the form over the screen it names (docs/web.md, 「A window an address opens」).
// A reader the request is not for is told so, and no form opens.
function answerAsk(ask: WindowAsk): void {
  const request = secretRequestOf(ask.query);

  if (request === null) return;

  const refusal = requestRefusalOf(request, reader.value, administrator.value);

  if (refusal !== null) {
    island.say({ title: t(refusal), tone: "warning" });

    return;
  }

  askSecret(state, { name: request.name, kind: request.kind, fields: request.fields, purpose: request.purpose, replace: false }, { kind: "request", room: roomOfRoute() });
}

useWindowAsk("secret", answerAsk);
</script>
