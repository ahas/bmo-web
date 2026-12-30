import { useGroupTalk } from "./group-talk-room";
import { useLiveTalk } from "./live-talk-room";
import { useTalkAsk } from "./talk-ask";
import { useTalkDesk } from "./talk-desk";

import type { Translate } from "#shared/wording";

// The console window carries the talk, whichever page asked for it (docs/web.md, 「Live talk」).

// The browser asks before a page holding a talk is left.
function askBeforeLeaving(event: BeforeUnloadEvent): void {
  event.preventDefault();
}

/** Carries the talk where this document's desk is its own, and answers that desk; null in a framed page. */
export function useTalkHost(t: Translate) {
  const { desk, view, hosts } = useTalkDesk();

  // A page framed by the console asks the desk of the window framing it.
  if (!hosts) return null;

  const { loggedIn } = useUserSession();
  const ask = useTalkAsk(t);
  const releases = [desk.connect("group", useGroupTalk(t))];

  // The talk with one reads the event stream, which a guest of a link holds none of.
  if (loggedIn.value) {
    // A talk asked for again from a notice that has stood a while asks as a press on a room does.
    const solo = useLiveTalk(t, (talk) => ask(view.value.talk, () => desk.start(talk)));

    releases.push(desk.connect("solo", solo));
  }

  const held = computed(() => view.value.talk !== null);

  watch(held, (on) => (on ? window.addEventListener("beforeunload", askBeforeLeaving) : window.removeEventListener("beforeunload", askBeforeLeaving)));
  onScopeDispose(() => {
    window.removeEventListener("beforeunload", askBeforeLeaving);
    for (const release of releases) release();
  });

  return { desk, view };
}
