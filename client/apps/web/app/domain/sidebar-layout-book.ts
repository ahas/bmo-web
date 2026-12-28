import { changeBook, heldByAccount } from "./change-book";

import { changedLayout, initialLayout } from "#shared/sidebar-layout";

import type { SidebarChange, SidebarLayout } from "#shared/sidebar-layout";
import type { Ref } from "vue";
import type { ChangeBook, ChangeStore } from "./change-book";

// The reader's sidebar arrangement as one browser tab holds it (docs/web.md, 「Sidebar」), kept as a change book keeps
// a value: the first arrangement until the server answers theirs, and no change taken before that.

export type SidebarLayoutStore = ChangeStore<SidebarLayout, SidebarChange>;

export type SidebarLayoutBook = ChangeBook<SidebarLayout, SidebarChange>;

export function sidebarLayoutBook(store: SidebarLayoutStore, answered?: SidebarLayout): SidebarLayoutBook {
  const changed = (layout: SidebarLayout, change: SidebarChange) => {
    const next = changedLayout(layout, change);

    return typeof next === "string" ? null : next;
  };

  return changeBook({ name: "the sidebar arrangement", store, changed, empty: initialLayout(), answered });
}

const held = heldByAccount<SidebarLayoutBook>();

/** The tab's one book of an account's arrangement, opened where the tab holds none of that account. */
export function heldSidebarLayoutBook(account: string, store: SidebarLayoutStore, answered?: SidebarLayout): SidebarLayoutBook {
  return held.of(account, () => sidebarLayoutBook(store, answered));
}

/** The tab's book let go of as the login changes. */
export function forgetSidebarLayout(): void {
  held.forget();
}

/** The arrangement the server read for the page it sent, with the account it is of. */
export function useSidebarLayoutSeed(): Ref<{ account: string; layout: SidebarLayout } | null> {
  return useState<{ account: string; layout: SidebarLayout } | null>("bmo-sidebar-layout", () => null);
}
