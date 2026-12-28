import { readSidebarChange } from "#shared/sidebar-layout";
import { wording } from "#shared/wording";

import { changeOwnSidebarLayout } from "../utils/sidebar-layout";

import type { SidebarLayout } from "#shared/sidebar-layout";

// One change of the logged-in account's own arrangement, so two tabs changing it at once keep both changes. The answer
// is the arrangement the change left.
export default defineEventHandler(async (event): Promise<SidebarLayout> => {
  const signed = await signedInUser(event);
  const change = readSidebarChange(await readBody(event));

  if (change === null) throw fail(400, wording("screens.error.sidebar_layout_shape"));

  return await changeOwnSidebarLayout(signed, change);
});
