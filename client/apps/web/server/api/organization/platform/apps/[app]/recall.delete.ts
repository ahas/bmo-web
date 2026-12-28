import { appParam, appsFailure, liftRecall } from "../../../../../utils/apps";
import { BUNDLES_WORD } from "../../../../../utils/bundles-news";
import { publishConsoleEvent } from "../../../../../utils/console-events";

// An app's recall lifted, so its publisher's declaration and every link below stand again (docs/web.md,
// 「System and organisation」, the apps tab): the administrator's.
export default defineEventHandler(async (event): Promise<null> => {
  const signed = await requireAdministrator(event);
  const app = appParam(getRouterParam(event, "app"));

  try {
    await liftRecall(app, signed);

    publishConsoleEvent(BUNDLES_WORD, {});

    return null;
  } catch (error) {
    throw appsFailure(error);
  }
});
