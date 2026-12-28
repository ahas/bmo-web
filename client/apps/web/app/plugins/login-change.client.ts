import { forgetGuideOpens } from "~/domain/guide";
import { forgetPinnedRooms } from "~/domain/pinned-rooms-book";
import { useKeptRooms } from "~/domain/room-kept";
import { forgetSectionAccess } from "~/domain/section-access";
import { forgetSidebarLayout, useSidebarLayoutSeed } from "~/domain/sidebar-layout-book";
import { useSignedLogin } from "~/domain/signed-login";

// What the tab knows of its reader belongs to the login it was read for (docs/web.md, 「Access」): as the login changes
// — a sign-in, a sign-out or one login handing over to another — the sections it reads, whether the start guide
// opens by itself for it, its own pinned rooms and its sidebar arrangement are forgotten at once, before the page the
// login leads to asks any of them, so that page reads them for the login that stands now. The rooms' saved copies are let go of but for that
// login's, at the start and at each change.
export default defineNuxtPlugin(() => {
  const login = useSignedLogin();
  const keptRooms = useKeptRooms();
  const arranged = useSidebarLayoutSeed();

  void keptRooms.purge(login.value);

  watch(
    login,
    (now) => {
      forgetSectionAccess();
      forgetGuideOpens();
      forgetPinnedRooms();
      forgetSidebarLayout();
      arranged.value = null;
      void keptRooms.purge(now);
    },
    { flush: "sync" }
  );
});
