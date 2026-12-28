import { appsFailure, ownApps } from "../../utils/apps";
import { serviceOff } from "../../utils/console-manifests";

import type { OwnApp } from "#shared/apps";

// The apps offered to the signed-in reader, each with what stands for them (docs/web.md, 「Settings」, the own apps
// section). One switched off for the whole deployment is left out.
export default defineEventHandler(async (event): Promise<OwnApp[]> => {
  try {
    return (await ownApps(await signedInUser(event))).filter(({ app }) => !serviceOff(app));
  } catch (error) {
    throw appsFailure(error);
  }
});
