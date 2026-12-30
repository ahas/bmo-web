import { useNarrow } from "bmo-ui/app/domain/screen";
import { getCurrentInstance } from "vue";

import { useHeldItems } from "~/domain/held-items";
import { markedFirst, useNoticeMarks } from "~/domain/notice-marks";
import { noticeKeys, unreadCount, useNoticeReads } from "~/domain/notice-reads";
import { useOwnerChecks } from "~/domain/owner-checks";
import {
  artifactsStand,
  askForDocument,
  holdSidePanel,
  openSideDocument,
  restoreSideDocuments,
  showSideDocument,
  sideDocument,
  sidePlace,
  standAt,
  standEmpty
} from "~/domain/side-documents";
import { useLentTabs } from "~/domain/side-lend";
import { useSignedLogin } from "~/domain/signed-login";
import { useSourceNotices, type NoticeSource } from "~/domain/source-notices";
import { useSystemNotices, type SystemNotice } from "~/domain/system-notices";
import { useTodoPanelLayout } from "~/domain/todo-settings";
import { useOpenQuestions, type QuestionCard } from "~/domain/questions";
import type { HeldItem, OwnerCheck } from "#shared/types";
import type { Translate } from "#shared/wording";

/** The side panel's tabs (docs/web.md, 「The side panel」). */
export type SideTab = "notices" | "todo" | "artifacts";

// The tabs kept as the reader's choice; where the artifacts tab stands is kept with each place's document.
type ChosenTab = Exclude<SideTab, "artifacts">;

// The tab the reader chose, kept in the browser they chose it in, as the panel's width and folding are, so the panel
// stands on the tab they left it.
const SIDE_TAB_KEY = "bmo-web.side-tab";

let restoredTab = false;

/** The tab the side panel shows, one for the aside and the drawer alike: the artifacts tab where this place stands on
 * it, else the notices or TODO choice kept in the browser it was made in, TODO until another is chosen. */
export function useSideTab() {
  const kept = useState<ChosenTab>("side-tab", () => "todo");
  const lent = useLentTabs();

  // The choice kept in this browser is put back once the component asking for it has mounted: the server drew the
  // default, and a value put back before hydration leaves the attributes the server drew standing on the elements.
  if (import.meta.client && !restoredTab) {
    restoredTab = true;

    const restore = (): void => {
      const held = readSideTab();

      if (held !== null) kept.value = held;
    };

    if (getCurrentInstance() === null) restore();
    else onMounted(restore);
  }

  return computed<SideTab>({
    get: () => (artifactsStand.value ? "artifacts" : kept.value),
    set: (next) => {
      if (next === "artifacts") {
        if (sideDocument.value === null) standEmpty();
        else showSideDocument(true);

        return;
      }

      kept.value = next;
      storeSideTab(next);
      // A layout sets the tab under lent tabs too, where the place's document stays as it was.
      if (lent.value === null) showSideDocument(false);
    }
  });
}

function isChosenTab(value: unknown): value is ChosenTab {
  return value === "notices" || value === "todo";
}

function readSideTab(): ChosenTab | null {
  try {
    const raw = window.localStorage.getItem(SIDE_TAB_KEY);

    if (raw === null) return null;

    const held: unknown = JSON.parse(raw);

    return isChosenTab(held) ? held : null;
  } catch {
    return null;
  }
}

function storeSideTab(tab: ChosenTab): void {
  if (!import.meta.client) return;

  try {
    window.localStorage.setItem(SIDE_TAB_KEY, JSON.stringify(tab));
  } catch {
    // A browser that refuses storage still keeps the choice for this visit.
  }
}

/** What waits on the owner (docs/web.md, 「The side panel」): the system's notices, the questions put to him, the checks
 * left to him on items whose work is done and the held items with what each waits for, read once for every place that
 * shows them. Those the reader marked important stand first among their own kind. The count takes a held item only
 * once every moment it waits for has ended, since then it waits on a decision alone, and only the notices the reader
 * has not marked read. */
export interface NoticeLists {
  system: ComputedRef<SystemNotice[]>;
  /** Reads the accounts the system's notices come from again. */
  rereadSystem: () => void;
  questions: ComputedRef<QuestionCard[]>;
  checks: ComputedRef<OwnerCheck[]>;
  held: ComputedRef<HeldItem[]>;
  /** Whether a check can be marked done here. */
  finishable: ComputedRef<boolean>;
  done: (id: number) => Promise<void>;
  /** Marks the checks named done in one request, answering how many were taken off. */
  doneAll: (ids: number[]) => Promise<number>;
}

export interface OwnerNotices extends NoticeLists {
  count: ComputedRef<number>;
  /** Whether a notice, by its key, is one the reader has not marked read. */
  unread: (key: string) => boolean;
  /** Marks every notice in the list read and answers how many were unread; throws where it could not be kept. */
  readAll: () => Promise<number>;
  /** Whether the reader marked a notice important, by its key. */
  important: (key: string) => boolean;
  /** Whether the kept marks have come, before which none can be changed. */
  markable: ComputedRef<boolean>;
  /** Marks or unmarks a notice as important; throws where it could not be kept. */
  mark: (key: string) => Promise<void>;
}

function useBoardNotices(t: Translate): NoticeLists {
  const { open } = useOpenQuestions(t);
  const { checks, done, doneAll } = useOwnerChecks();
  const { held } = useHeldItems();
  const system = useSystemNotices();

  return { system: system.notices, rereadSystem: system.reread, questions: open, checks, held, finishable: computed(() => true), done, doneAll };
}

/** The console's own notices, or a lender's where its `source` is given. */
export function useOwnerNotices(t: Translate, source?: () => NoticeSource): OwnerNotices {
  const lists = source === undefined ? useBoardNotices(t) : useSourceNotices(t, source);
  const name = source === undefined ? undefined : () => source().name;
  const reads = useNoticeReads(name);
  const marks = useNoticeMarks(name);
  const { questions: open, checks, held, system } = lists;
  const keys = computed(() => noticeKeys(system.value, open.value, checks.value, held.value));
  const important = (key: string): boolean => marks.marks.value.includes(key);
  // Every row a mark can stand on, a held item still waiting among them.
  const listed = computed(() => [
    ...open.value.map((question) => `q:${question.id}`),
    ...checks.value.map((check) => `c:${check.id}`),
    ...held.value.map((item) => `h:${item.id}`)
  ]);
  // Nothing is unread before the marks kept are known, so the lists that arrive first never flash the whole count.
  const count = computed(() => (reads.settled.value ? unreadCount(keys.value, reads.read.value) : 0));

  async function readAll(): Promise<number> {
    const marked = count.value;

    await reads.readAll(keys.value);

    return marked;
  }

  return {
    ...lists,
    questions: computed(() => markedFirst(open.value, (question) => important(`q:${question.id}`))),
    checks: computed(() => markedFirst(checks.value, (check) => important(`c:${check.id}`))),
    held: computed(() => markedFirst(held.value, (item) => important(`h:${item.id}`))),
    count,
    unread: (key) => reads.settled.value && !reads.read.value.includes(key),
    readAll,
    important,
    markable: computed(() => marks.settled.value),
    mark: (key) => marks.toggle(key, listed.value)
  };
}

/** The page the artifacts tab shows, a share page or a marked link's, none before one is opened. */
export function useSideShare() {
  return sideDocument;
}

/** Whether an address is one of the console's share pages, `<base>/<bundle>/share/<key>`, which open in the side
 * panel rather than leaving the console (docs/web.md, 「The side panel」). */
export function sharePage(href: string, origin: string, base: string): boolean {
  let url: URL;

  try {
    url = new URL(href, origin);
  } catch {
    return false;
  }

  const root = base.endsWith("/") ? base : `${base}/`;

  return url.origin === origin && url.pathname.startsWith(root) && /^[^/]+\/share\/[^/]+\/?$/.test(url.pathname.slice(root.length));
}

/** The attribute that leaves a link to the console to the browser, as a link meant to leave the side panel does,
 * such as one that opens the page in a new tab. */
export const SHARE_LEAVES_SIDE = "data-leaves-side";

/** The attribute that marks a link to another of the console's addresses to open in the side panel rather than go
 * there, as a document a screen lists does; its value, where it has one, is the panel's title. */
export const OPENS_IN_SIDE = "data-opens-side";

/** The address the artifacts tab frames: a share page as it stands, any other console page asked embedded. */
export function framedInSide(href: string, origin: string, base: string): string {
  if (sharePage(href, origin, base)) return href;

  const url = new URL(href, origin);

  url.searchParams.set("embed", "1");

  return url.href;
}

/** Opens a page in the artifacts tab, or in the lent tab that reads shares. */
export type SideOpener = (href: string, title: string) => void;

// The opener of the layout standing now, none under a page that has no side panel.
let opener: SideOpener | null = null;

export function sideOpener(): SideOpener | null {
  return opener;
}

/** Stands this layout's side panel as the one a page opens in while the layout stands; `reveal` shows the panel. */
export function useSideOpener(reveal: () => void): void {
  if (import.meta.client) {
    const login = useSignedLogin();
    const router = useRouter();

    watch(() => sidePlace(login.value, router.currentRoute.value.path), standAt, { immediate: true, flush: "sync" });
  }

  const { collapsed, setCollapsed } = useTodoPanelLayout();
  const asideShown = useNarrow("(min-width: 1280px)");
  const drawerOpen = useState<boolean>("todo-open", () => false);
  let release: (() => void) | null = null;

  // The drawer opens by a press, or by an address naming a TODO item.
  watch(drawerOpen, (now) => {
    if (now) askForDocument();
  });

  const open: SideOpener = (href, title) => {
    openSideDocument(href, title);
    reveal();
  };

  onMounted(() => {
    restoreSideDocuments();
    opener = open;
    release = holdSidePanel({
      read: () => ({ folded: collapsed.value, drawer: drawerOpen.value, seen: asideShown.value ? !collapsed.value : drawerOpen.value }),
      putBack: (look) => {
        if (look.folded) setCollapsed(true);
        if (!look.drawer) drawerOpen.value = false;
      }
    });
  });
  onBeforeUnmount(() => {
    if (opener === open) opener = null;
    release?.();
  });
}
