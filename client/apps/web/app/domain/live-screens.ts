import { onScopeDispose, watch } from "vue";

import { screenAt, useConsoleScreens, useLingeringScreen, useScreenTakenDown, useScreensLacking, useScreensReader } from "./console-screens";
import { retryDelay, useConsoleBundlesEvents } from "./events";
import { ensureSectionAccess, useSectionAccess, useSectionAccessReady } from "./section-access";
import { coalesced } from "./sidebar-unread";

// The list of screens kept current while a shell stands (docs/web.md, 「Screens a unit brings」): read again on the
// console's word that it may have changed and each time the tab's stream opens.

// How many times a read that failed or came back lacking is tried again before the next word is waited for.
const READ_AGAIN = 5;

type Later = (run: () => void, ms: number) => () => void;

function afterTimeout(run: () => void, ms: number): () => void {
  const timer = setTimeout(run, ms);

  return () => clearTimeout(timer);
}

/** A read made on each word, one at a time, and tried again on the stream's own delays; `readOnce` answers whether
 * it needs no other try. */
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

/** One read of the list, `listed` following one that could be read; answers whether it needs no other try. */
export async function readWhole<Screens>(read: () => Promise<Screens | null>, lacking: { readonly value: boolean }, listed: (screens: Screens) => Promise<void>): Promise<boolean> {
  const screens = await read();

  if (screens === null) return false;

  await listed(screens);

  return !lacking.value;
}

/** Follows the list of screens while the shell calling it stands. */
export function useLiveConsoleScreens(): void {
  const nuxtApp = useNuxtApp();
  const screens = useConsoleScreens();
  const lingering = useLingeringScreen();
  const lacking = useScreensLacking();
  const takenDown = useScreenTakenDown();
  const access = useSectionAccess();
  const accessReady = useSectionAccessReady();
  const reader = useScreensReader();
  const router = useRouter();
  const reading = rereading(() =>
    readWhole(
      () => reader(router.currentRoute.value.path),
      lacking,
      async (read) => {
        // A member is listed a screen by their section permissions, which may predate the section of a new one.
        if (accessReady.value && read.some((screen) => screen.section !== undefined && !(screen.section in access.value))) {
          await nuxtApp.runWithContext(() => ensureSectionAccess(true)).catch(() => undefined);
        }
      }
    )
  );

  useConsoleBundlesEvents(reading.word);
  onScopeDispose(reading.stop);

  // A tab standing on an app switched off goes to the front door, with no way back to the address that is gone.
  watch(
    takenDown,
    (name) => {
      if (name === null) return;

      takenDown.value = null;
      void router.replace("/");
    },
    { immediate: true }
  );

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
