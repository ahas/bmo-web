import { roomToAsk } from "../domain/room-place";

import type { ListedRoom } from "#shared/types";

// Longer than the server's own wait on the holding unit, so its null answer arrives first.
const PLACE_ASK_TIMEOUT_MS = 5000;

// A plain address of a room a unit holds goes to the screen that holds it (docs/web.md, 「A room a unit holds」). It
// runs after the sign-in's own middleware; with no place answered, the room opens.
export default defineNuxtRouteMiddleware(async (to, from) => {
  const nuxtApp = useNuxtApp();

  // A page the server drew was asked there already.
  if (import.meta.client && nuxtApp.isHydrating && nuxtApp.payload.serverRendered) return;

  const chatId = roomToAsk(to, {
    from: import.meta.server || nuxtApp.isHydrating ? null : from.path,
    framed: import.meta.client && window.top !== window,
    listed: useNuxtData<ListedRoom[]>("rooms").data.value ?? []
  });

  if (chatId === null) return;

  const answer = await useRequestFetch()<{ place: string | null }>(`/api/rooms/${chatId}/place`, { timeout: PLACE_ASK_TIMEOUT_MS }).catch(() => null);

  if (answer?.place) return navigateTo({ path: answer.place, query: to.query, hash: to.hash });
});
