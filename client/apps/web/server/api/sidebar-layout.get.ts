import { ownSidebarLayout } from "../utils/sidebar-layout";

import type { SidebarLayout } from "#shared/sidebar-layout";

// How the logged-in account arranged its sidebar.
export default defineEventHandler(async (event): Promise<SidebarLayout> => {
  const signed = await signedInUser(event);

  return await ownSidebarLayout(signed.name);
});
