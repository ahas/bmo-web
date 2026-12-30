import { useConfirm } from "./confirm";
import { useLiveTalks } from "./live-talk-hold";
import { asksFirst } from "./talk-desk";

import type { Talk } from "./talk-desk";
import type { Translate } from "#shared/wording";

// A talk ends as its person ends it, so one started over another is asked about (docs/web.md, 「Live talk」).

/** Runs `start` within the press where no other talk stands, else once the person has said yes. */
export function useTalkAsk(t: Translate): (standing: Talk | null, start: () => void) => void {
  const confirm = useConfirm();

  return (standing, start) => {
    if (!asksFirst(standing, useLiveTalks().elsewhere())) return start();

    void confirm({ title: t("room.message.talk_switch_ask"), confirm: t("room.action.talk_switch") }).then((yes) => {
      if (yes) start();
    });
  };
}
