import { onScopeDispose, watch } from "vue";

import { screenAt, useConsoleScreens, useLingeringScreen, useScreensReader } from "./console-screens";
import { retryDelay, useConsoleBundlesEvents } from "./events";
import { ensureSectionAccess, useSectionAccess, useSectionAccessReady } from "./section-access";
import { coalesced } from "./sidebar-unread";

// The list of screens kept current while a shell stands (docs/web.md, 「Screens a unit brings」): read again on the
// console's word that it may have changed and each time the tab's stream opens.

// How many times a read that failed is tried again before the next word is waited for.
const READ_AGAIN = 5;

type Later = (run: () => void, ms: number) => () => void;

function afterTimeout(run: () => void, ms: number): () => void {
  const timer = setTimeout(run, ms);

  return () => clearTimeout(timer);
}

/** A read made on each word, one at a time, and tried again on the stream's own delays where it fails; `readOnce`
 * answers whether it read. */
export function rereading(readOnce: () => Promise<boolean>, later: Later = afterTimeout): { word: () => void; stop: () => void } {
  let tries = 0;
  let stopped = false;
  let cancel: (() => void) | null = null;

  function forget(): void {
    cancel?.();
    cancel = null;
  }

  const read = coalesced(async () => {
    if (stopped) return;

    const done = await readOnce();

    forget();

    if (done || stopped || tries >= READ_AGAIN) return;

    tries += 1;
    cancel = later(() => void read(), retryDelay(tries));
  });

  return {
    word: () => {
      forget();
      tries = 0;
      void read();
    },
    stop: () => {
      stopped = true;
      forget();
    }
  };
}

/** Follows the list of screens while the shell calling it stands. */
export function useLiveConsoleScreens(): void {
  const nuxtApp = useNuxtApp();
  const screens = useConsoleScreens();
  const lingering = useLingeringScreen();
  const access = useSectionAccess();
  const accessReady = useSectionAccessReady();
  const reader = useScreensReader();
  const router = useRouter();
  const reading = rereading(async () => {
    const read = await reader(router.currentRoute.value.path);

    if (read === null) return false;

    // A member is listed a screen by their section permissions, which may predate the section of a new one.
    if (accessReady.value && read.some((screen) => screen.section !== undefined && !(screen.section in access.value))) {
      await nuxtApp.runWithContext(() => ensureSectionAccess(true)).catch(() => undefined);
    }

    return true;
  });

  useConsoleBundlesEvents(reading.word);
  onScopeDispose(reading.stop);

  // A screen kept only because the reader stood on it leaves the list once they have left it.
  watch(
    () => router.currentRoute.value.path,
    (path) => {
      const name = lingering.value;

      if (name === null || screenAt(screens.value, path)?.name === name) return;

      screens.value = screens.value.filter((screen) => screen.name !== name);
      lingering.value = null;
    },
    { immediate: true }
  );
}
