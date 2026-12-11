import { useIsland } from "bmo-ui/app/domain/island";

import { useConfirm } from "~/domain/confirm";

import type { RoomCleared } from "#shared/types";

// A room's record cleared (docs/web.md, 「Clearing a room's record」): asked for first in a dialog that says what goes
// and what stays, as every act that takes something away is, then carried out for everyone. Answers whether the record
// was cleared; a refusal is said in the pack's sentence for it.
export function useRoomClear(): (chatId: number, title: string) => Promise<boolean> {
  const { t } = useI18n();
  const island = useIsland(t);
  const askFirst = useConfirm();

  return async (chatId, title) => {
    const going = await askFirst({
      title: t("room.message.clear_ask"),
      item: title,
      effect: t("room.message.clear_note"),
      confirm: t("room.action.clear_record")
    });

    if (!going) return false;

    try {
      await $fetch<RoomCleared>(`/api/rooms/${chatId}/clear`, { method: "POST" });
    } catch (error) {
      island.fail(error, t("room.error.clear_failed"));

      return false;
    }

    island.say({ title: t("room.message.cleared"), description: title, tone: "success" });

    return true;
  };
}
