import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { handlePop, holdHistory } from "bmo-ui/app/domain/layers";
import { effectScope, nextTick, onScopeDispose, ref, watch } from "vue";

import { globalsRestoredAfter } from "../../support/globals";
import { useDocumentBack } from "../../../apps/web/app/domain/side-back";
import {
  askForDocument,
  closeSideDocument,
  openSideDocument,
  restoreSideDocuments,
  showSideDocument,
  sideDocument,
  sidePlace,
  standAt
} from "../../../apps/web/app/domain/side-documents";

// The history entry of the side panel's document (docs/web.md, 「The side panel」).

const A = sidePlace("user:back", "/rooms/1");
const B = sidePlace("user:back", "/rooms/2");
const held = new Map<string, string>();
// The history's entries, the current one at `at`.
let entries: unknown[] = [null];
let at = 0;

globalsRestoredAfter(["window", "watch", "onScopeDispose", "useRouter"]);
Object.assign(globalThis, {
  watch,
  onScopeDispose,
  useRouter: () => ({ options: {}, beforeEach: () => {} }),
  window: {
    location: { origin: "https://console.test" },
    addEventListener: () => {},
    localStorage: { getItem: (key: string) => held.get(key) ?? null, setItem: (key: string, value: string) => held.set(key, value) }
  }
});

// A press of back, and the landing of any step the layers take themselves.
function back(): void {
  at -= 1;
  handlePop(entries[at]);
}

const visible = ref(false);
const scope = effectScope();

// Shows or hides the panel, as the component reads it.
async function seen(now: boolean): Promise<void> {
  visible.value = now;
  await nextTick();
}

beforeAll(() => {
  holdHistory({
    pushState: (state) => {
      entries = [...entries.slice(0, at + 1), state];
      at += 1;
    },
    back,
    get state() {
      return entries[at];
    },
    href: "https://console.test/rooms/1"
  });
  standAt(A);
  restoreSideDocuments();
  scope.run(() => useDocumentBack(visible, "aside", ref(0)));
});
afterAll(() => {
  closeSideDocument();
  scope.stop();
  holdHistory(null);
});

describe("the back gesture and the side panel's document", () => {
  test("a document a press showed has an entry, and back closes it", async () => {
    openSideDocument("/share/a", "A");
    await seen(true);
    expect(at).toBe(1);

    back();
    await seen(false);
    expect(sideDocument.value).toBeNull();
    expect(at).toBe(0);
  });

  test("a document back in view with no press gets no entry, until a press shows it", async () => {
    openSideDocument("/share/a", "A");
    await seen(true);
    await seen(false);
    expect(at).toBe(0);

    // Come to the place again, and read it back, as a page loaded there does.
    standAt(B);
    standAt(A);
    restoreSideDocuments();
    await seen(true);
    expect(at).toBe(0);

    // The panel unfolded, or the drawer opened.
    await seen(false);
    askForDocument();
    await seen(true);
    expect(at).toBe(1);
    await seen(false);

    // The tab pressed after coming back.
    standAt(B);
    standAt(A);
    showSideDocument(false);
    showSideDocument(true);
    await seen(true);
    expect(at).toBe(1);
  });

  test("two places each with a document close one by one on the way back", async () => {
    await seen(false);
    const [C, D] = [sidePlace("user:back", "/rooms/3"), sidePlace("user:back", "/rooms/4")];
    const start = at;

    standAt(C);
    openSideDocument("/share/c", "C");
    await seen(true);
    // A move of the reader's to another place: the address first, then the panel.
    entries = [...entries.slice(0, at + 1), null];
    at += 1;
    standAt(D);
    await seen(false);
    openSideDocument("/share/d", "D");
    await seen(true);
    expect(at).toBe(start + 3);

    back();
    await seen(false);
    expect(sideDocument.value).toBeNull();

    back();
    standAt(C);
    await seen(true);
    expect(sideDocument.value?.href).toBe("/share/c");
    expect(at).toBe(start + 1);

    back();
    await seen(false);
    expect(sideDocument.value).toBeNull();
    expect(at).toBe(start);
  });
});
