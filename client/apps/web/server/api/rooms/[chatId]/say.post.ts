import { MAX_SAY_TEXT_LENGTH } from "#shared/config";
import { wording } from "#shared/wording";

import { sayAsAccount, speakerOf } from "../../../utils/console-rooms";
import { requireWritableRoom } from "../../../utils/room-reach";

import type { SentMessage, TextMention } from "#shared/types";

interface SayBody {
  text?: unknown;
  // The number of the message this answers, when it is a reply.
  replyTo?: unknown;
  // The people the words name, each the span of the words that stands for them (docs/web.md, the room screen's section
  // on mentions).
  mentions?: unknown;
  // The key the screen put on this send, the same on every try of it (docs/web.md, the room screen's section on a send going once).
  key?: unknown;
}

// What a person types here is said in the room as their own words, through the receiver, under the signed-in account
// (docs/web.md, the room screen's input box): the receiver files it under the account's own sender, on the one road
// every account speaks on. From there it is an ordinary message: the receiver keeps it and the room's agent answers
// it.
export default defineEventHandler(async (event): Promise<SentMessage> => {
  await requireUserSession(event);

  const chatId = requireChatId(event);

  await requireWritableRoom(event, chatId);
  const speaker = await speakerOf(await signedInUser(event));
  const body = await readBody<SayBody>(event);
  const written = typeof body?.text === "string" ? body.text : "";
  const text = written.trim();

  if (text === "") {
    throw fail(400, wording("room.error.say_empty"));
  }

  if (text.length > MAX_SAY_TEXT_LENGTH) {
    throw fail(400, wording("common.error.too_long", { n: MAX_SAY_TEXT_LENGTH.toLocaleString("ko-KR") }));
  }

  const replyTo = replyToOf(body?.replyTo);

  // The receiver's refusal of a reply — a message it cannot find — is said by the pack's sentence for its code. The
  // send waits for the receiver's answer however long the road takes, and what it came to is written under its
  // key; a try of a send still going under its key comes back as a 504, which the screen checks rather than
  // calling it failed.
  return sendOnce<SentMessage>(
    chatId,
    sendKeyOf(body?.key),
    async () => ({ messageId: await sayAsAccount(chatId, speaker, text, replyTo, mentionsOf(body?.mentions, written, text)) }),
    () => {
      throw fail(504, wording("room.status.checking"));
    }
  );
});

// The people a send names, as spans of the trimmed words: each a whole-number span of the words as written with a
// person's number, moved by what the trim took off the front, and kept only where it stands inside the trimmed words.
function mentionsOf(value: unknown, written: string, text: string): TextMention[] {
  if (!Array.isArray(value)) return [];

  const lead = written.length - written.trimStart().length;
  const found: TextMention[] = [];

  for (const one of value as { offset?: unknown; length?: unknown; person?: unknown }[]) {
    if (typeof one !== "object" || one === null) continue;

    const { offset, length, person } = one;

    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || !Number.isSafeInteger(person)) continue;

    const start = (offset as number) - lead;

    if (start < 0 || (length as number) <= 0 || start + (length as number) > text.length) continue;

    found.push({ offset: start, length: length as number, person: person as number });
  }

  return found;
}
