import { islandState, useIsland } from "bmo-ui/app/domain/island";
import { computed, onBeforeUnmount, onMounted, onScopeDispose, watch } from "vue";

import { screenAt, useConsoleScreens, useLingeringScreen, useNewerScreens, useScreenTakenDown, useScreensLacking, useScreensReader } from "./console-screens";
import { retryDelay, useConsoleBundlesEvents } from "./events";
import { usePanelScreens } from "./panel-lend";
import { ensureSectionAccess, useSectionAccess, useSectionAccessReady } from "./section-access";
import { coalesced } from "./sidebar-unread";

import type { Translate } from "#shared/wording";

// The list of screens kept current while a shell stands (docs/web.md, 「Screens a unit brings」): read again on the
// console's word that it may have changed, each time the tab's stream opens and as the tab comes back into view.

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

const NEW_SCREEN = "new-screen";

// Says in the notice island that a reload brings newer files of the screen stood on, or of one a panel was drawn of
// (docs/web.md, 「Screens a unit brings」). Put away, it is said again for still newer files or after a new failure.
function useNewScreenNotice(): void {
  const t = (useNuxtApp().$i18n as { t: Translate }).t;
  const island = useIsland(t);
  const notices = islandState();
  const screens = useConsoleScreens();
  const newer = useNewerScreens();
  const drawn = usePanelScreens();
  const told = useState<string[]>("console-screens-told", () => []);
  const router = useRouter();
  const shown = () => [notices.value.standing, ...notices.value.waiting].filter((notice) => notice !== null);
  const up = () => shown().some((notice) => notice.key === NEW_SCREEN);
  const outdated = computed(() => {
    const standing = screenAt(screens.value, router.currentRoute.value.path)?.name;

    return Object.values(newer.value)
      .filter((screen) => screen.name === standing || drawn.value.includes(screen.name))
      .map((screen) => `${screen.name} ${screen.module} ${screen.stylesheet}`);
  });
  const say = () => {
    island.say({
      key: NEW_SCREEN,
      tone: "info",
      title: t("app.message.new_screen"),
      actions: [{ label: t("app.action.reload"), tone: "primary", press: () => window.location.reload() }],
      duration: null
    });
  };

  watch(
    outdated,
    (now, before) => {
      if (now.length === 0) {
        if (!up()) return;

        island.settle(NEW_SCREEN);
        // Taken down with nobody putting it away, so the same files are told of again.
        told.value = told.value.filter((one) => !before?.includes(one));
      } else if (now.some((one) => !told.value.includes(one))) {
        told.value = [...new Set([...told.value, ...now])];
        say();
      }
    },
    { immediate: true }
  );

  watch(
    () => shown().filter((notice) => notice.tone === "error"),
    (now, before) => {
      if (outdated.value.length > 0 && !up() && now.some((notice) => !before.includes(notice))) say();
    }
  );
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

  // A tab that came back into view reads again, since its stream may have said nothing while the browser held it.
  function onVisible(): void {
    if (document.visibilityState === "visible") reading.word();
  }

  useConsoleBundlesEvents(reading.word);
  onMounted(() => document.addEventListener("visibilitychange", onVisible));
  onBeforeUnmount(() => document.removeEventListener("visibilitychange", onVisible));
  onScopeDispose(reading.stop);
  useNewScreenNotice();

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
