import { appsOffRead, readAppsOff } from "../utils/apps-off";
import { BUNDLES_WORD, bundlesTeller } from "../utils/bundles-news";
import { publishConsoleEvent } from "../utils/console-events";
import { attachmentsStand, everyUnitAnswered, onBundlesRead, readManifests, silentBundles } from "../utils/console-manifests";
import { attachmentsKnown } from "../utils/slots";
import { spaced } from "../utils/usage-news";

// The units' manifests (docs/web.md, 「Screens a unit brings」): asked when the server starts and once a minute
// after, so a unit that comes up brings its screen and one that goes takes it with it. No manifest is asked until the
// table of the apps switched off has been read once, so none of them ever stands; a later read of it that fails leaves
// the list as it was last read.
const EVERY_MS = 60_000;
// Until the apps switched off and the attachments have each been read once, they are asked for this often.
const UNREAD_EVERY_MS = 1_000;
// The span the word of a changed list is said once in, since units answer in bursts as the server starts.
const SAID_EVERY_MS = 1_000;

export default defineNitroPlugin((nitro) => {
  let timer: ReturnType<typeof setInterval> | null = null;

  let failing = false;

  // Whether the apps switched off are known, read again now; a run of failed reads is logged once.
  const appsOffKnown = async () => {
    try {
      await readAppsOff();
      failing = false;
    } catch (error) {
      if (!failing) console.error("console bundles: the apps switched off were not read:", error);
      failing = true;
    }

    return appsOffRead();
  };

  const read = async () => {
    if (!(await appsOffKnown()) || closed) return;

    await readManifests().catch((error: unknown) => console.error("console bundles: the manifests were not read:", error));
  };

  let unread: ReturnType<typeof setTimeout> | null = null;
  let closed = false;

  const awaitAttachments = () => {
    unread = setTimeout(async () => {
      if (appsOffRead() && attachmentsKnown()) return;

      const stand = (appsOffRead() || (await appsOffKnown())) && (await attachmentsStand().catch(() => false));

      if (closed) return;
      if (stand) void read();
      else awaitAttachments();
    }, UNREAD_EVERY_MS);
  };

  const news = spaced(() => publishConsoleEvent(BUNDLES_WORD, {}), SAID_EVERY_MS);
  const tell = bundlesTeller(news.say);
  const unheard = onBundlesRead((bundles) => tell(bundles, silentBundles(), everyUnitAnswered()));

  void read();
  timer = setInterval(() => void read(), EVERY_MS);
  awaitAttachments();

  nitro.hooks.hook("close", () => {
    if (timer !== null) clearInterval(timer);

    timer = null;
    closed = true;
    if (unread !== null) clearTimeout(unread);
    unheard();
    news.stop();
  });
});
