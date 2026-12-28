import { useHeldItems } from "~/domain/held-items";
import { openQuestions } from "~/domain/questions";
import { useNowSeconds } from "bmo-ui/app/domain/time";

import type { NoticeLists } from "~/domain/side-panel";
import type { JobQuestion, OwnerCheck } from "#shared/types";
import type { Translate } from "#shared/wording";

/** A question a lender hands the notices panel: its words and choices, the answer its job would take by itself, and
 * when that happens, in epoch milliseconds, where its clock runs. */
export interface LentQuestion {
  id: number;
  itemId: number;
  text: string;
  choices: string[];
  recommendation: string | null;
  state: "open" | "paused";
  dueAt: number | null;
}

/** What a lender hands the notices panel. `name` keeps its reads and marks apart, lower-case letters, digits and
 * hyphens up to 26; `queue` names the queue whose held items stand. Without `done` no check can be marked done. */
export interface NoticeSource {
  name: string;
  queue: string;
  questions: LentQuestion[];
  checks: OwnerCheck[];
  done?: (ids: number[]) => Promise<number>;
  onItem?: (id: number) => void;
}

// The question in the shape the panel words it from. Nothing here reads who asked it or when.
export function lentQuestion(question: LentQuestion): JobQuestion {
  const named = question.recommendation;
  const at = named === null ? -1 : question.choices.indexOf(named);

  return {
    id: question.id,
    todoId: question.itemId,
    asker: "",
    answerer: null,
    question: question.text,
    options: question.choices,
    recommended: at === -1 ? null : at,
    recommendation: at === -1 ? named : null,
    why: "",
    askedAt: 0,
    dueAt: question.state === "paused" || question.dueAt === null ? null : Math.ceil(question.dueAt / 1000),
    chosen: null,
    answer: null,
    pausedLeft: question.state === "paused" ? 0 : null,
    settledAt: null,
    settledBy: null
  };
}

/** The notices of a lender's source: its questions and checks as handed, its queue's held items, and no system
 * notice. */
export function useSourceNotices(t: Translate, source: () => NoticeSource): NoticeLists {
  const { held } = useHeldItems(() => source().queue);
  const { now, sync } = useNowSeconds(1_000);
  // The checks marked done here, which the lender's next read no longer lists.
  const marked = useState<Record<string, number[]>>("lent-checks-done", () => ({}));
  const under = (): number[] => marked.value[source().name] ?? [];

  onMounted(sync);

  watch(
    () => source().checks,
    (checks) => {
      const still = under().filter((id) => checks.some((check) => check.id === id));

      if (still.length !== under().length) marked.value = { ...marked.value, [source().name]: still };
    },
    { immediate: true }
  );

  async function doneAll(ids: number[]): Promise<number> {
    const { done, name } = source();

    if (done === undefined) return 0;

    const cleared = await done(ids);

    marked.value = { ...marked.value, [name]: [...new Set([...(marked.value[name] ?? []), ...ids])] };

    return cleared;
  }

  return {
    system: computed(() => []),
    rereadSystem: () => undefined,
    questions: computed(() => openQuestions(t, source().questions.map(lentQuestion), now.value)),
    checks: computed(() => source().checks.filter((check) => !under().includes(check.id))),
    held,
    finishable: computed(() => source().done !== undefined),
    done: async (id) => {
      await doneAll([id]);
    },
    doneAll
  };
}
