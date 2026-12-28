import { readGroupFolds, withFolds } from "./agents";

import type { Folds } from "./agents";
import type { Ref } from "vue";

// Which of the sidebar's folders the reader has folded away, kept in the browser it was chosen in; a folder never
// touched stands open. Unlike the arrangement it is not the account's.

const FOLDS_KEY = "bmo-web.app-folds";

let restored = false;

export function useAppFolds(): { folds: Ref<Folds>; setFold: (id: string, open: boolean) => void } {
  const folds = useState<Folds>("bmo-app-folds", () => ({}));

  // Read once the page stands: the server drew every folder open, and the first frame here must match it.
  onMounted(() => {
    if (restored) return;

    restored = true;
    folds.value = readFolds();
  });

  function setFold(id: string, open: boolean): void {
    folds.value = withFolds(folds.value, [id], open ? [id] : []);

    try {
      window.localStorage.setItem(FOLDS_KEY, JSON.stringify(folds.value));
    } catch {
      // A browser that refuses storage still keeps the sidebar as it stands for this visit.
    }
  }

  return { folds, setFold };
}

function readFolds(): Folds {
  try {
    const raw = window.localStorage.getItem(FOLDS_KEY);

    return readGroupFolds(raw === null ? null : JSON.parse(raw));
  } catch {
    return {};
  }
}
