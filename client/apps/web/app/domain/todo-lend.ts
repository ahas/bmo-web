import { markRaw, provide, reactive } from "vue";

import LentTodoPanel from "~/components/LentTodoPanel.vue";

import type { Component } from "vue";
import type { TodoGoalApi } from "~/domain/todo-goals";

/** The key a screen a unit brings borrows the TODO panel by (docs/web.md, 「The side panel」). */
export const CONSOLE_TODO_PANEL = "bmo-console-todo-panel";

/** An act the lender adds to the panel: in its head, in a heading's menu or at the end of a row's menu. */
export interface LentAction {
  label: string;
  icon: string;
  onSelect: () => void;
}

/** A line as the lender is told of it. */
export interface LentRow {
  id: number;
  group: string | null;
}

/** What the lent panel takes: the queue it stands, the functions over the lender's goals, which are its headings, the
 *  lender's acts, a goal to show with the call that says it stands, and the call made as a line changes where it
 *  stands. */
export interface LentTodoPanelProps {
  queue: string;
  goals: TodoGoalApi;
  actions?: LentAction[];
  rowMenu?: (item: LentRow) => LentAction[];
  reveal?: string | null;
  onRevealed?: () => void;
  onChanged?: () => void;
}

export interface ConsoleTodoPanelOffer {
  component: Component;
}

/** The lent panels mounted where each copy of the side panel stands. */
export const lentPanelMounted = reactive({ aside: 0, drawer: 0 });

/** Offers the panel to every screen under the layout. */
export function provideConsoleTodoPanel(): void {
  provide<ConsoleTodoPanelOffer>(CONSOLE_TODO_PANEL, { component: markRaw(LentTodoPanel) });
}
