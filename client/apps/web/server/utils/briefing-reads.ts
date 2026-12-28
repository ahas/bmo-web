import { wording } from "#shared/wording";

import { readableRooms, readsRoom } from "./room-reach";
import { SPEECH_SLOT } from "./slots";
import { unitFetch } from "./units";
import { BRIEFING_MESSAGE_IDS, voiceNamed } from "./voice";

import type { AppBriefing } from "#shared/types";
import type { H3Event } from "h3";
import type { EngineBriefing } from "./voice";

// The voice engine's briefings as one reader may read them (docs/web.md, 「Access」). The console asks the engine
// on its own key, which judges no room, so the rooms are judged here.

const PAGE = 1000;

/** How far back the missed briefings are read at the most. */
export const MISSED_REACH_MS = 24 * 60 * 60 * 1000;

export function appBriefing({ id, chatId, messageId, title, kind, durationMs, finishedAt }: EngineBriefing): AppBriefing {
  return { id, chatId, messageId, title, kind, durationMs, finishedAt };
}

async function engineRead<T>(path: string): Promise<T> {
  if (!voiceNamed()) throw fail(503, wording("briefing.error.no_engine"));

  return await unitFetch<T>(SPEECH_SLOT, path, undefined, { exactIds: BRIEFING_MESSAGE_IDS });
}

/** One briefing of a room the reader reads; any other is refused as one that does not stand. */
export async function readableBriefing(event: H3Event, id: number): Promise<EngineBriefing> {
  const briefing = await engineRead<EngineBriefing>(`/briefings/${id}`).catch((error: unknown) => {
    if ((error as { statusCode?: unknown }).statusCode === 404) return null;

    throw error;
  });

  if (briefing === null || !(await readsRoom(event, briefing.chatId))) throw fail(404, wording("briefing.error.not_found"));

  return briefing;
}

/** The auto-played briefings of the reader's rooms that finished after `since`, oldest first, without the lines of a
 * live talk the reader held. */
export async function missedBriefings(event: H3Event, since: number, reader: number | null): Promise<AppBriefing[]> {
  const rooms = await readableRooms(event);
  const found: EngineBriefing[] = [];
  let after: number | null = null;

  for (;;) {
    const page: { items: EngineBriefing[]; more: boolean } = await engineRead(
      `/briefings?finishedAfter=${since}&limit=${PAGE}${after === null ? "" : `&after=${after}`}`
    );

    found.push(...page.items);

    const last = page.items.at(-1);

    if (!page.more || last === undefined) break;

    after = last.id;
  }

  return found.filter((one) => rooms.has(one.chatId) && !(reader !== null && one.talkAccount === reader)).map(appBriefing);
}
