import { refusalOf, refusalText } from "~/domain/refusal";
import { joinedTags } from "~/domain/todos";
import { tagIdsOf } from "#shared/todo-tags";

import type { AccountTodoTag, TodoItem, TodoTag } from "#shared/types";

// The tags a panel's rows are marked and narrowed by (docs/web.md, the TODO panel's section): the console's own are
// each account's, and a lent panel stands on its lender's, all one list.

/** What a panel calls for the tags of its items. A refused call rejects with `code` and `message`, the words shown. */
export interface TodoTagApi {
  // Whether the reader may put tags on items and take them off.
  editable: boolean;
  list: () => Promise<TodoTag[]>;
  // Sets the whole set of tags on the item.
  put: (item: number, ids: string[]) => Promise<void>;
}

export interface TagFields {
  name: string;
  description: string;
  color: TodoTag["color"];
}

const tagAt = (id: string): string => `/api/todos/tags/${encodeURIComponent(id)}`;

/** The accounts' tags, over the console's own routes. */
export const consoleTagList: Pick<TodoTagApi, "list" | "put"> = {
  list: () => $fetch<AccountTodoTag[]>("/api/todos/tags"),
  put: async (item, ids) => {
    await $fetch(`/api/todos/${item}/tags`, { method: "PUT", body: { ids } });
  }
};

/** The acts that keep the reader's own list. */
export const ownTagActs = {
  create: (fields: TagFields) => $fetch<AccountTodoTag>("/api/todos/tags", { method: "POST", body: fields }),
  change: (id: string, fields: TagFields) => $fetch<AccountTodoTag>(tagAt(id), { method: "PATCH", body: fields }),
  remove: async (id: string) => {
    await $fetch(tagAt(id), { method: "DELETE" });
  }
};

const accountOf = (tag: TodoTag): number | undefined => (tag as Partial<AccountTodoTag>).account;

/** The tags of the list an item stands in: every one read where they are a lender's, and on the console's own panel
 *  its account's, a `<service>:<id>` scope's item having none there. */
export function tagsOfList(held: readonly TodoTag[], item: Pick<TodoItem, "account" | "scoped">, lent: boolean): TodoTag[] {
  if (lent) return [...held];

  return item.scoped ? [] : held.filter((tag) => accountOf(tag) === item.account);
}

/** The tags of a list that an item carries, in the list's order; an id the list does not hold is passed over. */
export function carriedTags(list: readonly TodoTag[], ids: readonly string[]): TodoTag[] {
  return list.filter((tag) => ids.includes(tag.id));
}

/** The pressed tags once the line they are pressed in has been read: an id it no longer holds is let go. */
export function pressedStill(pressed: string | null, line: readonly TodoTag[]): string | null {
  return joinedTags(tagIdsOf(pressed).filter((id) => line.some((tag) => tag.id === id)));
}

export interface TodoTagsOptions {
  // The lender's tags; undefined on the console's own panel.
  lender: () => TodoTagApi | undefined;
  lent: boolean;
  reader: () => number | null;
  // Whether the reader may change items of the account.
  mayChange: (account: number | null) => boolean;
}

/** The tags one panel holds, and what its rows, its window and its tag line read of them. */
export function useTodoTags(options: TodoTagsOptions) {
  const { t } = useI18n();
  const held = shallowRef<TodoTag[] | null>(null);
  const failure = ref("");
  // Whether a read has answered, as against tags standing from a kept board.
  const answered = ref(false);
  const reading = ref(false);
  let generation = 0;

  onScopeDispose(() => { generation++; });

  // A lender that hands no tags has its panel draw none.
  const api = (): Pick<TodoTagApi, "list" | "put"> | undefined => (options.lent ? options.lender() : consoleTagList);

  // The tags of a kept board, standing until a read answers.
  function seed(kept: TodoTag[] | null): void {
    held.value ??= kept;
  }

  async function load(): Promise<void> {
    const mine = ++generation;
    const source = api();

    if (source === undefined) {
      held.value = [];
      answered.value = true;

      return;
    }

    reading.value = true;
    failure.value = "";
    try {
      const read = await source.list();

      if (mine === generation) {
        held.value = read;
        answered.value = true;
      }
    } catch (error) {
      if (mine === generation) failure.value = refusalText(refusalOf(error), {}, t, t("tag.error.load_failed"));
    } finally {
      if (mine === generation) reading.value = false;
    }
  }

  // The tag line: the lender's tags, or the reader's own. Null until they are known.
  const line = computed<TodoTag[] | null>(() => {
    if (held.value === null || (!options.lent && options.reader() === null)) return null;

    return tagsOfList(held.value, { account: options.reader(), scoped: false }, options.lent);
  });

  const listOf = (item: TodoItem): TodoTag[] => tagsOfList(held.value ?? [], item, options.lent);

  // The same array for an item kept as it was over the same tags, so its row is not drawn again.
  let drawn = new WeakMap<TodoItem, TodoTag[]>();
  let drawnOf: TodoTag[] | null = null;

  function of(item: TodoItem): TodoTag[] {
    const tags = held.value;

    if (tags !== drawnOf) {
      drawn = new WeakMap();
      drawnOf = tags;
    }

    const found = drawn.get(item) ?? carriedTags(listOf(item), item.tags);

    drawn.set(item, found);

    return found;
  }

  function mayPut(item: TodoItem): boolean {
    const allowed = options.lent ? options.lender()?.editable === true : item.account !== null && options.mayChange(item.account);

    return allowed && listOf(item).length > 0;
  }

  // Only ids the list holds are sent, since a lender refuses one it no longer holds.
  async function put(item: TodoItem, ids: readonly string[]): Promise<void> {
    const known = carriedTags(listOf(item), ids).map((tag) => tag.id);

    await api()?.put(item.id, known);
  }

  return { held, answered, failure, reading, line, seed, load, listOf, of, mayPut, put };
}

export type TodoTags = ReturnType<typeof useTodoTags>;
