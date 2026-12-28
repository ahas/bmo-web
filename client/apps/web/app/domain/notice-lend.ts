import { markRaw, provide } from "vue";

import LentNoticePanel from "~/components/LentNoticePanel.vue";
import { useOwnerNotices } from "~/domain/side-panel";

import type { NoticeSource } from "~/domain/source-notices";
import type { Translate } from "#shared/wording";
import type { Component, ComputedRef } from "vue";

/** The key a screen a unit brings borrows the notices panel by (docs/web.md, 「The side panel」). */
export const CONSOLE_NOTICES = "bmo-console-notices";

/** The panel takes `source`; `unread`, called in a component's setup with a read of the source, answers how many of
 *  its notices the reader has not marked read. */
export interface ConsoleNoticesOffer {
  component: Component;
  unread: (source: () => NoticeSource) => ComputedRef<number>;
}

/** Offers the notices panel to every screen under the layout. */
export function provideConsoleNotices(t: Translate): void {
  provide<ConsoleNoticesOffer>(CONSOLE_NOTICES, {
    component: markRaw(LentNoticePanel),
    unread: (source) => useOwnerNotices(t, source).count
  });
}
