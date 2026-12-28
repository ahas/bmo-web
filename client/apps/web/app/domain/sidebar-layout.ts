import { useIsland } from "bmo-ui/app/domain/island";

import { useLiveRefresh } from "./events";
import { heldSidebarLayoutBook, sidebarLayoutBook, useSidebarLayoutSeed } from "./sidebar-layout-book";

import type { SidebarChange, SidebarLayout } from "#shared/sidebar-layout";
import type { SidebarLayoutBook, SidebarLayoutStore } from "./sidebar-layout-book";

// How the reader arranged their own sidebar (docs/web.md, 「Sidebar」). The console keeps it on the server, so it
// stands in another browser and on another device.

const ADDRESS = "/api/sidebar-layout";

const store: SidebarLayoutStore = {
  read: async () => await $fetch<SidebarLayout>(ADDRESS),
  change: async (change) => await $fetch<SidebarLayout>(ADDRESS, { method: "PATCH", body: change })
};

/**
 * The reader's own arrangement, from the first frame where the server read it for the page, else read once the browser
 * stands. It follows the account signed in, so a shell that stands through a change of login holds the new one's. A
 * change that is refused is told to the reader.
 */
export function useSidebarLayout(): SidebarLayoutBook {
  const { t } = useI18n();
  const island = useIsland(t);
  const seed = useSidebarLayoutSeed();
  const { loggedIn, user } = useUserSession();
  const book = computed(() => {
    const account = user.value?.name ?? "";
    const answered = seed.value?.account === account ? seed.value.layout : undefined;

    // The server renders for many readers in one process, so it keeps none of theirs.
    return import.meta.client ? heldSidebarLayoutBook(account, store, answered) : sidebarLayoutBook(store, answered);
  });
  const readUnread = () => {
    if (loggedIn.value && !book.value.known.value && !book.value.reading.value) void book.value.read();
  };

  onMounted(() => {
    readUnread();
    watch(book, readUnread);
  });

  return {
    value: computed(() => book.value.value.value),
    known: computed(() => book.value.known.value),
    reading: computed(() => book.value.reading.value),
    failure: computed(() => book.value.failure.value),
    read: () => book.value.read(),
    close: () => book.value.close(),
    change: async (change: SidebarChange) => {
      try {
        await book.value.change(change);
      } catch (error) {
        island.fail(error, t("screens.error.sidebar_layout_failed"));
      }
    }
  };
}

/** Reads the arrangement again where a room was given another number, and where the stream comes back from a drop. */
export function useLiveSidebarLayout(book: SidebarLayoutBook): void {
  useLiveRefresh(() => void book.read(), { on: ["room-moved"] });
}
