import type { Ref } from "vue";

import { GUIDE_PATH } from "#shared/guide";

// Whether the start guide opens by itself for the signed-in reader (docs/web.md, 「The start guide」), read once for
// each login (「Access」): a member whose own supply is required and holds none on is led to it from every page until
// the guide reads it again and finds one on; the administrator is led to it once.

export { GUIDE_PATH };

// How many times the answer was forgotten, so an answer asked before the login changed is never kept.
function forgottenState(): Ref<number> {
  return useState<number>("guide-opens-forgotten", () => 0);
}

/** Whether the guide opens by itself now: null until it has been read. */
export function guideOpensState(): Ref<boolean | null> {
  return useState<boolean | null>("guide-opens", () => null);
}

/** Whether no supervisor stands: null until it has been read. */
export function supervisorMissingState(): Ref<boolean | null> {
  return useState<boolean | null>("guide-supervisor-missing", () => null);
}

interface OpensAnswer {
  opens: boolean;
  supervisorMissing: boolean;
}

/** Whether no supervisor stands read again, leaving whether the guide opens by itself as it is. */
export async function readSupervisorMissing(): Promise<void> {
  const state = supervisorMissingState();
  const forgotten = forgottenState();
  const asked = forgotten.value;
  const answer = await $fetch<OpensAnswer>("/api/me/guide/opens").catch(() => null);

  if (answer !== null && asked === forgotten.value) state.value = answer.supervisorMissing;
}

/** Whether the guide opens by itself, read where it has not been yet; a read that fails asks nothing. */
export async function guideOpens(): Promise<boolean> {
  const state = guideOpensState();
  const missing = supervisorMissingState();
  const forgotten = forgottenState();
  const asked = forgotten.value;

  if (state.value !== null) return state.value;

  // Drawn on the server, the question carries the reader's own sign-in; a read that fails is asked again next time.
  const fetcher = useRequestFetch();
  const answer = await fetcher<OpensAnswer>("/api/me/guide/opens").catch(() => null);
  const opens = answer?.opens ?? null;

  if (asked === forgotten.value) {
    state.value = opens;
    if (answer !== null) missing.value = answer.supervisorMissing;
  }

  return opens === true;
}

/** The answer forgotten as the login changes, so the next page asks it for the login that stands now. */
export function forgetGuideOpens(): void {
  forgottenState().value += 1;
  guideOpensState().value = null;
  supervisorMissingState().value = null;
}

/** The guide's question asked again, as its page does once a step may have changed the answer. */
export async function guideOpensAgain(): Promise<boolean> {
  guideOpensState().value = null;

  return await guideOpens();
}
