import { useGroupTalk } from "./group-talk-room";
import { useLiveTalk } from "./live-talk-room";
import { useTalkDesk } from "./talk-desk";

import type { Translate } from "#shared/wording";

// The console window carries the talk, whichever page asked for it (docs/web.md, 「Live talk」).

// The browser asks before a page holding a talk is left.
function askBeforeLeaving(event: BeforeUnloadEvent): void {
  event.preventDefault();
}

export function useTalkHost(t: Translate): void {
  const { desk, view, hosts } = useTalkDesk();

  // A page framed by the console asks the desk of the window framing it.
  if (!hosts) return;

  const { loggedIn } = useUserSession();
  const releases = [desk.connect("group", useGroupTalk(t))];

  // The talk with one reads the event stream, which a guest of a link holds none of.
  if (loggedIn.value) {
    const solo = useLiveTalk(t, (talk) => {
      if (view.value.talk === null) desk.start(talk);
    });

    releases.push(desk.connect("solo", solo));
  }

  const held = computed(() => view.value.talk !== null);

  watch(held, (on) => (on ? window.addEventListener("beforeunload", askBeforeLeaving) : window.removeEventListener("beforeunload", askBeforeLeaving)));
  onScopeDispose(() => {
    window.removeEventListener("beforeunload", askBeforeLeaving);
    for (const release of releases) release();
  });
}
