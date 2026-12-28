import { useSidebarLayoutSeed } from "~/domain/sidebar-layout-book";

import type { SidebarLayout } from "#shared/sidebar-layout";

// The sidebar in the signed-in account's own arrangement from its first frame (docs/web.md, 「Sidebar」): the server
// reads it for the page it sends. Where it cannot, the page stands in the first arrangement and the browser reads it.
export default defineNuxtPlugin(async () => {
  const seed = useSidebarLayoutSeed();
  const { loggedIn, user } = useUserSession();

  if (!import.meta.server || !loggedIn.value) return;

  try {
    const layout = await useRequestFetch()<SidebarLayout>("/api/sidebar-layout");

    seed.value = { account: user.value?.name ?? "", layout };
  } catch (error) {
    console.warn(`the sidebar arrangement was not read for the page: ${String(error)}`);
  }
});
