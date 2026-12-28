import type { AskedFolder } from "./folder-dialog";
import type { SidebarLayoutBook } from "./sidebar-layout-book";
import type { RoomGroup } from "#shared/sidebar-layout";
import type { Translate } from "#shared/wording";

/** What a room group is called: the reader's name for it, else the language's own word. */
export function groupName(t: Translate, group: RoomGroup): string {
  return group.name ?? t("screens.label.room_group");
}

/** The folder dialog opened on a group's name and colour; a group left without a name keeps the language's word. */
export function askedGroup(t: Translate, layout: SidebarLayoutBook, group: RoomGroup, title: "screens.title.group_new" | "screens.title.group_edit"): AskedFolder {
  return {
    title: t(title),
    stands: true,
    name: group.name,
    colour: group.colour,
    fallback: t("screens.label.room_group"),
    save: (name, colour) => void layout.change({ kind: "restyle", list: "roomGroups", id: group.id, name, colour })
  };
}

/** The dialog on a group just made, or none where the arrangement did not take it. */
export function askedNewGroup(t: Translate, layout: SidebarLayoutBook, id: string): AskedFolder | null {
  const made = layout.value.value.roomGroups.find((group) => group.id === id);

  return made === undefined ? null : askedGroup(t, layout, made, "screens.title.group_new");
}
