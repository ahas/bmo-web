import { useIsland } from "bmo-ui/app/domain/island";

import type { Translate } from "#shared/wording";

// A window standing on an older build loads again as it moves (docs/web.md, 「Running as a service」): Nuxt's
// `chunk-reload`, held off while the window carries a live talk, which a load would end.
export default defineNuxtPlugin((nuxtApp) => {
  const router = useRouter();
  const { baseURL } = useRuntimeConfig().app;
  const t = (nuxtApp.$i18n as { t: Translate }).t;
  const island = useIsland(t);
  const chunkErrors = new Set<unknown>();
  // The window's own desk, so a guest's talk of a link counts and a framed page, which carries none, never holds.
  const talking = (): boolean => window.bmoTalkDesk?.talking === true;
  const pathOf = (to: { fullPath: string }): string => `${baseURL.replace(/\/+$/, "")}${to.fullPath}`;

  router.beforeEach(() => chunkErrors.clear());
  nuxtApp.hook("app:chunkError", ({ error }) => {
    chunkErrors.add(error);
  });
  nuxtApp.hook("app:manifest:update", () => {
    router.beforeResolve((to) => {
      if (!talking()) reloadNuxtApp({ path: pathOf(to), persistState: true });
    });
  });
  router.onError((error, to) => {
    if (!chunkErrors.has(error)) return;
    if (!talking()) return reloadNuxtApp({ path: pathOf(to), persistState: true });

    island.say({
      key: "talk-page-held",
      tone: "warning",
      title: t("app.message.page_held_talk"),
      actions: [{ label: t("app.action.reload"), tone: "primary", press: () => reloadNuxtApp({ path: pathOf(to), persistState: true, force: true }) }],
      duration: null
    });
  });
});
