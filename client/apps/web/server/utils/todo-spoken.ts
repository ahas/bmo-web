import { exactJson } from "./exact-json";
import { job, jobCall } from "./job";
import { exactAnswer, receiver } from "./receiver";

import type { ExactMessageId, TodoSpokenLine } from "#shared/types";
import type { components as ReceiverComponents } from "@bmo/receiver-client/schema";

// The label naming the room and the messages an item was asked in (bmo-pipeline's item filings).
const ASKED_MESSAGES = "asked-messages";
const ITEM_IDS: ReadonlySet<string> = new Set(["messageId"]);

type Spoken = Awaited<ReturnType<typeof exactAnswer<ReceiverComponents["schemas"]["SpokenLines"]>>>["lines"];

interface Entry {
  messageId: ExactMessageId | null;
  at: number;
}

interface Asked {
  labels: Record<string, string>;
  roomId?: number | null;
  scope: string | null;
  conversation: Entry[];
}

// The room an item was asked in, looked in first; the receiver finds a message held elsewhere by its own number.
function askedRoom(item: Asked): number | null {
  const named = Number(item.labels[ASKED_MESSAGES]?.split(":")[0] || item.roomId || item.scope);

  return Number.isSafeInteger(named) && named !== 0 ? named : null;
}

/** What was said in the voice messages of an item's conversation, as the receiver keeps them: with `wait`, heard and
 * mended first. Nothing where the receiver cannot be asked, so the item reads as it is stored. The rooms are not yet
 * judged: the caller keeps the lines of the rooms its reader reads. */
export async function readTodoSpoken(id: number, wait: boolean): Promise<TodoSpokenLine[]> {
  // Read as text, so a message number past 2^53 keeps its digits.
  const text = await jobCall<string, { code?: string; error?: string }>(
    job().GET("/items/{itemId}", { params: { path: { itemId: id } }, parseAs: "text" }) as never
  );
  const item = exactJson(text, ITEM_IDS) as Asked;
  const entries = item.conversation.flatMap((entry, index) =>
    entry.messageId === null ? [] : [{ index, at: entry.at, messageId: entry.messageId }]
  );

  if (entries.length === 0) return [];

  const room = askedRoom(item);
  let lines: Spoken;

  try {
    const lineIds = entries.map((entry) => ({ messageId: entry.messageId, sentAt: entry.at }));
    const answer = await exactAnswer<ReceiverComponents["schemas"]["SpokenLines"]>(
      receiver().POST("/spoken-lines", { body: { wait, lines: lineIds, ...(room === null ? {} : { room }) }, parseAs: "text" })
    );

    lines = answer.lines;
  } catch (error) {
    console.warn(`item ${id}: what was said aloud could not be read:`, error);

    return [];
  }

  return entries.flatMap((entry) => {
    const line = lines.find((one) => String(one.messageId) === entry.messageId && one.sentAt === entry.at);

    if (line === undefined) return [];

    return [{
      index: entry.index,
      at: Math.floor(entry.at / 1000),
      roomId: line.roomId,
      messageId: entry.messageId,
      words: line.words ?? null,
      seconds: line.seconds ?? null,
      recording: line.recording ?? null,
      settled: line.settled
    }];
  });
}
