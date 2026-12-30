import { onScopeDispose, ref, shallowRef } from "vue";

// Whether a talk can be joined, asked again until it is answered (docs/web.md, 「The talk of several」).

export const TALK_CHECK_WAIT_MS = 10_000;
const FIRST_REPEAT_MS = 3_000;
const LAST_REPEAT_MS = 30_000;

export type TalkCheckStage = "idle" | "checking" | "unchecked" | "settled";

export interface TalkCheckDeps {
  after: (ms: number, run: () => void) => () => void;
  page: () => { hidden: boolean };
  // Calls `woke` when the browser comes online or the page is shown or hidden, until called off.
  wakes: (woke: () => void) => () => void;
}

const browserDeps: TalkCheckDeps = {
  after: (ms, run) => {
    const timer = setTimeout(run, ms);

    return () => clearTimeout(timer);
  },
  page: () => ({ hidden: document.hidden }),
  wakes: (woke) => {
    window.addEventListener("online", woke);
    document.addEventListener("visibilitychange", woke);

    return () => {
      window.removeEventListener("online", woke);
      document.removeEventListener("visibilitychange", woke);
    };
  }
};

/** `ask` answers what is settled and throws where it could not tell; a throw or silence is asked again. */
export function useTalkCheck<T>(ask: (signal: AbortSignal) => Promise<T>, deps: TalkCheckDeps = browserDeps) {
  const stage = ref<TalkCheckStage>("idle");
  const found = shallowRef<T | null>(null);
  const asking = ref(false);
  let wait = FIRST_REPEAT_MS;
  // Calls off the ask under way, or the wait for the next one.
  let pending: (() => void) | undefined;
  let unwatch: (() => void) | undefined;
  let over = false;

  function halt(): void {
    pending?.();
    pending = undefined;
    asking.value = false;
  }

  function rest(): void {
    halt();
    unwatch?.();
    unwatch = undefined;
  }

  function send(): void {
    halt();

    const aborter = new AbortController();
    let live = true;
    const silent = deps.after(TALK_CHECK_WAIT_MS, () => unanswered());

    pending = () => {
      live = false;
      silent();
      aborter.abort();
    };
    asking.value = true;
    ask(aborter.signal).then(
      (answer) => {
        if (live) settle(answer);
      },
      () => {
        if (live) unanswered();
      }
    );
  }

  function settle(answer: T): void {
    rest();
    found.value = answer;
    stage.value = "settled";
  }

  function unanswered(): void {
    halt();
    stage.value = "unchecked";
    unwatch ??= deps.wakes(woke);
    pending = deps.after(wait, () => {
      if (!deps.page().hidden) send();
    });
    wait = Math.min(wait * 2, LAST_REPEAT_MS);
  }

  function woke(): void {
    if (!asking.value && !deps.page().hidden) send();
  }

  function check(): void {
    if (over) return;

    wait = FIRST_REPEAT_MS;
    // A repeat of an unchecked one keeps its notice standing.
    if (stage.value !== "unchecked") {
      found.value = null;
      stage.value = "checking";
    }
    send();
  }

  onScopeDispose(() => {
    over = true;
    rest();
  });

  return { stage, found, asking, check };
}

export type TalkStanding = "open" | "closed" | "over";

const REFUSED: Readonly<Record<string, TalkStanding>> = { "no-link": "closed", "no-talk": "over" };

/** How a talk link stands, read off the refusal's code alone; throws where the answer does not tell. */
export async function askTalkLink(address: string, init: RequestInit = {}): Promise<TalkStanding> {
  // Asked for as JSON, or a browser's refusal may be drawn as a page.
  const answer = await fetch(address, { ...init, headers: { accept: "application/json" } });
  const body = (await answer.json()) as { signedIn?: unknown; data?: { code?: unknown } } | null;

  if (answer.ok && typeof body?.signedIn === "boolean") return "open";

  const code = body?.data?.code;

  if (!answer.ok && typeof code === "string" && Object.hasOwn(REFUSED, code)) return REFUSED[code]!;

  throw new Error(`the talk link could not be checked (${answer.status})`);
}
