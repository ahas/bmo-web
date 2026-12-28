import { changedLayout, FOLDERS_MOST, initialLayout, LIST_MOST, NAME_MOST, readSidebarLayout } from "#shared/sidebar-layout";
import { wording } from "#shared/wording";

import { useWebSql } from "./db";
import { fail } from "./fail";

import type { SidebarChange, SidebarLayout } from "#shared/sidebar-layout";
import type { SignedIn } from "./accounts";

// How each account arranged its sidebar (docs/accounts.md, 「A person's sidebar arrangement」): one row of
// `web_sidebar_layouts` to a login, holding the document as JSON.

/** The account's own arrangement, the first one where it kept none and where the stored text does not read as one. */
export async function ownSidebarLayout(user: string): Promise<SidebarLayout> {
  return storedLayout(await useWebSql().get("SELECT layout FROM web_sidebar_layouts WHERE user_name = $1", user));
}

/**
 * One change made to the account's own arrangement, answering the arrangement it leaves; a change refused changes
 * nothing. The row is inserted before it is locked, so changes made at once are made one after another and the write
 * waits for a move of the whole table (`POST /room-moves`) before it holds a row that move needs.
 */
export async function changeOwnSidebarLayout(signed: SignedIn, change: SidebarChange): Promise<SidebarLayout> {
  const sql = useWebSql();
  const now = Date.now();

  return await sql.transaction(async () => {
    await sql.run("INSERT INTO web_sidebar_layouts (user_name, user_id, layout, updated_at) VALUES ($1, $2, $3, $4) ON CONFLICT (user_name) DO NOTHING", signed.name, signed.id, JSON.stringify(initialLayout()), now);

    const before = storedLayout(await sql.get("SELECT layout FROM web_sidebar_layouts WHERE user_name = $1 FOR UPDATE", signed.name));
    const layout = changedLayout(before, change);

    if (layout === "invalid") throw fail(400, wording("screens.error.sidebar_layout_shape"));
    if (layout === "full") throw fail(413, wording("screens.error.sidebar_layout_too_large", { folders: FOLDERS_MOST, entries: LIST_MOST, name: NAME_MOST }));

    await sql.run("UPDATE web_sidebar_layouts SET user_id = $2, layout = $3, updated_at = $4 WHERE user_name = $1", signed.name, signed.id, JSON.stringify(layout), now);

    return layout;
  });
}

function storedLayout(row: unknown): SidebarLayout {
  if (row === null) return initialLayout();

  try {
    return readSidebarLayout(JSON.parse((row as { layout: string }).layout));
  } catch {
    return initialLayout();
  }
}
