import { folderTone } from "./folder-colours";
import { countText } from "./numbers";
import { FOLDED_MARK } from "./screens";

import type { NavigationMenuItem } from "@nuxt/ui";
import type { FolderColour } from "#shared/sidebar-layout";
import type { Translate } from "#shared/wording";

/** A closed folder or group of the folded sidebar: its mark, dotted while it holds something new, its rows opening beside it. */
export function foldedFolder<Item extends NavigationMenuItem>(
  t: Translate,
  folder: { id: string; name: string; colour: FolderColour | null; count: number },
  children: Item[]
): NavigationMenuItem {
  const entry: NavigationMenuItem = {
    label: folder.name,
    icon: "i-material-symbols-folder",
    value: folder.id,
    "aria-label": folder.name,
    children,
    ui: { linkLeadingIcon: folderTone(folder.colour) }
  };

  if (folder.count === 0) return entry;

  return {
    ...entry,
    ui: { ...entry.ui, link: `${FOLDED_MARK} after:bg-primary` },
    "aria-description": t("screens.aria.screen_unread", { name: folder.name, count: countText(folder.count) })
  };
}
