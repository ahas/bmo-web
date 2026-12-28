import { useSignedUser } from "./access";
import { useConsoleFeatures } from "./console-features";
import { featuredScreens, memberListsScreen, SCREENS, screensWithBundles } from "./screens";
import { useSectionAccess, useSectionAccessReady } from "./section-access";

import type { ConsoleScreen } from "#shared/console-bundles";
import type { MaybeRefOrGetter, Ref } from "vue";
import type { Screen } from "./screens";

/**
 * The screens the sidebar lists for its reader, followed as they stand: for the administrator every one the
 * deployment's features leave them, for a member those they may open (docs/web.md, 「Access」).
 */
export function useListedScreens(bundles: Ref<readonly ConsoleScreen[]>, administrator: MaybeRefOrGetter<boolean>): Ref<Screen[]> {
  const features = useConsoleFeatures();
  const access = useSectionAccess();
  const accessReady = useSectionAccessReady();
  const signedUser = useSignedUser();

  return computed(() => {
    if (toValue(administrator)) return screensWithBundles(bundles.value, featuredScreens(features.value, SCREENS, true));

    return screensWithBundles(bundles.value, featuredScreens(features.value)).filter((screen) =>
      memberListsScreen(screen, access.value, accessReady.value, signedUser.value !== null)
    );
  });
}
