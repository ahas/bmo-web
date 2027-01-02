import { done } from "./unit-answer";
import { job, jobCall } from "./job";
import { JOB_CODES } from "./job-codes";
import { onBoard } from "./todos";
import { fail } from "./fail";
import { refusalReason } from "./units";
import { TAG_LABEL } from "#shared/todo-tags";
import { FOLDER_COLOURS } from "#shared/sidebar-layout";
import { recordOrEmpty } from "#shared/answer-values";
import { wording } from "#shared/wording";

import type { components } from "bmo-job-client";
import type { AccountTodoTag } from "#shared/types";

// The tags of the accounts' own lists, as bmo-job keeps them (its `docs/api.md`, 「Tags」). Every call is made for the
// signed-in person, whose own relations bmo-job judges; a project's tags are its own and are not these.

type Tag = components["schemas"]["Tag"];
type TagColor = components["schemas"]["TagColor"];

const REFUSED = { passStatus: [403], codes: JOB_CODES };

function tagRow({ id, account, name, description, color, position }: Tag): AccountTodoTag {
  return { id, account, name, description, color, position };
}

/** The tags the reader views, in their lists' order: one account's where named. */
export async function readTodoTags(account: number | null): Promise<AccountTodoTag[]> {
  const page = await jobCall(job().GET("/tags", { params: { query: account === null ? {} : { account } } }), REFUSED);

  return page.items.map(tagRow);
}

interface TagFields {
  name?: string;
  description?: string;
  color?: TagColor;
}

// The fields of a tag a screen sent, each of its own shape; anything else in the body is left behind.
function tagFieldsOf(body: unknown): TagFields {
  const held = recordOrEmpty(body);
  const fields: TagFields = {};
  const refused = () => fail(400, wording("common.error.bad_action"));

  for (const name of ["name", "description"] as const) {
    const value = held[name];

    if (value === undefined) continue;
    if (typeof value !== "string") throw refused();

    fields[name] = value;
  }

  if (held.color !== undefined) {
    const color = FOLDER_COLOURS.find((one) => one === held.color);

    if (color === undefined) throw refused();

    fields.color = color;
  }

  return fields;
}

/** Makes a tag in the person's own list, which bmo-job takes a tag naming no account to join. */
export async function createTodoTag(body: unknown): Promise<AccountTodoTag> {
  const { name, description, color } = tagFieldsOf(body);

  if (name === undefined || color === undefined) throw fail(400, wording("common.error.bad_action"));

  return tagRow(await jobCall(job().POST("/tags", { body: { name, description, color } }), REFUSED));
}

export async function changeTodoTag(id: string, body: unknown): Promise<AccountTodoTag> {
  return tagRow(await jobCall(job().PATCH("/tags/{tagId}", { params: { path: { tagId: id } }, body: tagFieldsOf(body) }), REFUSED));
}

export async function deleteTodoTag(id: string): Promise<void> {
  await done(job().DELETE("/tags/{tagId}", { params: { path: { tagId: id } } }), REFUSED);
}

/**
 * Sets the whole set of an item's tags, its other labels standing. An item of a `<service>:<id>` scope takes its tags through the
 * unit that holds the scope, and an item of no account belongs to no list.
 */
export async function putTodoTags(item: number, body: unknown): Promise<void> {
  const { ids } = recordOrEmpty(body);

  if (!Number.isSafeInteger(item) || !Array.isArray(ids) || !ids.every((id) => typeof id === "string" && id !== "" && !id.includes(","))) {
    throw fail(400, wording("common.error.bad_action"));
  }

  const held = await jobCall(job().GET("/items/{itemId}", { params: { path: { itemId: item } } }), REFUSED);

  if (!onBoard(held) || held.account === null || held.account === undefined) throw fail(400, wording("common.error.bad_action"));

  const labels = { [TAG_LABEL]: ids.length === 0 ? null : ids.join(",") };
  const changed = await jobCall(job().PATCH("/items", { body: { ids: [item], labels } }), REFUSED);
  const [refused] = changed.refused;

  if (refused !== undefined) {
    const coded = JOB_CODES[refused.code];

    throw fail(409, coded === undefined ? refusalReason(refused, 409, false) : wording(coded));
  }
}
