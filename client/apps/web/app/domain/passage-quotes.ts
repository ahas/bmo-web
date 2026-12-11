import { Lexer } from "marked";

import { PASSAGE_QUOTE_LIMIT } from "#shared/config";
import { SOURCE_ID_HOLE, SOURCE_NAME_HOLE } from "#shared/quote-source";

import type { ExactMessageId, Quote } from "#shared/types";
import type { Translate } from "#shared/wording";

// A passage of a message a person quoted, with the words they put on it (docs/web.md, the room screen's section on
// quoting passages). Several of them go out as one message: the person's own words first, then each message named
// once with its passages under it, their words after each. The line carries the message's id, so the agent reading
// the message knows which of its messages each passage came from, and the console reads the same message back into
// its passages to mark them where they stand.
export interface MessageQuote extends Quote {
  // What of the message the quote is: the passage chosen from it.
  scope: "passage";
  // The line naming that message, as the message carries it.
  source: string;
  // The passage as it was chosen.
  text: string;
  // The words put on it; empty where none were.
  note: string;
}

// A passage waiting in the box until the message goes, under a key of its own.
export interface PassageQuote extends MessageQuote {
  key: string;
}

// A message read back into the words typed beside its passages and the passages themselves.
export interface QuotedWords {
  words: string;
  quotes: MessageQuote[];
}

// What reads a line as the source line a send writes, giving the id it names, or null for any other line.
export type SourceReader = (line: string) => ExactMessageId | null;

let made = 0;

// A passage chosen from a message, its words kept to the limit and its source line written by the pack.
export function passageQuote(t: Translate, messageId: ExactMessageId, senderName: string, text: string, note: string): PassageQuote {
  const name = senderName.replace(/\s+/gu, " ").trim();
  const passage = text.trim();

  made += 1;

  return {
    key: `quote-${made}-${messageId}`,
    messageId,
    scope: "passage",
    senderName: name,
    source: t("room.message.quote_source", { name, id: messageId }),
    text: passage.length > PASSAGE_QUOTE_LIMIT ? `${passage.slice(0, PASSAGE_QUOTE_LIMIT - 1)}…` : passage,
    note: note.trim()
  };
}

// The source line exactly as one of the packs writes it, read off their shapes (`#shared/quote-source`), with any name
// and the id in their places: a line a person typed that only looks like it, a `#12` over a quote, is not one.
export function sourceReader(shapes: readonly string[]): SourceReader {
  const patterns = [...new Set(shapes)]
    .filter((shape) => shape.includes(SOURCE_ID_HOLE))
    .map((shape) => {
      const escaped = shape.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&").replace(SOURCE_NAME_HOLE, ".+").replace(SOURCE_ID_HOLE, "(\\d+)");

      return new RegExp(`^${escaped}$`, "u");
    });

  return (line) => {
    const trimmed = line.trim();

    for (const pattern of patterns) {
      const id = pattern.exec(trimmed)?.[1];

      if (id !== undefined) return id;
    }

    return null;
  };
}

// The one message the words and the passages go out as: the typed words first, then each message named once with the
// passages chosen from it under it in the order they were chosen, each as a markdown quote with its words after it.
export function quotedMessage(words: string, quotes: readonly MessageQuote[]): string {
  const parts = words.trim() === "" ? [] : [words.trim()];
  // One line names a message however many passages came from it, so a reader sees each source once.
  const sourced = new Map<ExactMessageId, MessageQuote[]>();

  for (const quote of quotes) {
    const held = sourced.get(quote.messageId);

    if (held === undefined) sourced.set(quote.messageId, [quote]);
    else held.push(quote);
  }

  for (const held of sourced.values()) {
    // The first passage stands straight under its source line, which is how a reader knows what names it; the rest
    // stand under it as their own quoted blocks.
    held.forEach((quote, at) => {
      const lines = quote.text.split("\n").map((line) => (line.trim() === "" ? ">" : `> ${line}`));
      const block = at === 0 ? `${quote.source}\n${lines.join("\n")}` : lines.join("\n");

      parts.push(quote.note === "" ? block : `${block}\n\n${quote.note}`);
    });
  }

  return parts.join("\n\n");
}

// A message's words read back into its passages, through the markdown reader every message is drawn with: a line
// naming a message, with a quoted block straight under it, opens that message's passages, and every quoted block
// standing on its own under it — parted from what went before by a blank line, which is how a send sets each
// passage — is another passage of that message until another line names a new one. What stands before the first
// passage is the words typed beside them, and what follows a passage is the words put on it, a `>` line run into
// those words among them: it quotes nothing, since the words put on a passage are the person's own. Both the shape
// a send writes now, with a source named once for all its passages, and the one it wrote before, with a source over
// every passage, read alike. A message holding none reads as null.
export function messageQuotes(text: string, source: SourceReader): QuotedWords | null {
  if (!text.includes("\n>")) return null;

  const tokens = new Lexer({ gfm: true }).lex(text);
  const quotes: MessageQuote[] = [];
  let words = "";
  // The message the quoted blocks under it belong to, until a line names another.
  let named: { messageId: ExactMessageId; source: string } | null = null;

  for (let at = 0; at < tokens.length; at += 1) {
    const token = tokens[at]!;
    const next = tokens[at + 1];

    if (token.type === "paragraph" && next?.type === "blockquote") {
      const id = sourceId(token.raw, source);

      if (id !== null) {
        named = { messageId: id, source: token.raw.trim() };
        quotes.push({ messageId: id, scope: "passage", senderName: null, source: named.source, text: (next as { text: string }).text.trim(), note: "" });
        at += 1;
        continue;
      }
    }

    // A block that stands on its own under a passage, parted from it by a blank line, is the next passage the send
    // wrote; a `>` line running on from the words after a passage is one of those words.
    if (token.type === "blockquote" && named !== null && tokens[at - 1]?.type === "space") {
      quotes.push({ messageId: named.messageId, scope: "passage", senderName: null, source: named.source, text: (token as { text: string }).text.trim(), note: "" });
      continue;
    }

    if (quotes.length === 0) words += token.raw;
    else quotes[quotes.length - 1]!.note += token.raw;
  }

  if (quotes.length === 0) return null;

  return { words: words.trim(), quotes: quotes.map((quote) => ({ ...quote, note: quote.note.trim() })) };
}

// The id a line names where it is one line standing straight over a quoted block.
function sourceId(raw: string, source: SourceReader): ExactMessageId | null {
  const line = raw.replace(/\n+$/u, "");

  return line.includes("\n") ? null : source(line);
}

// The message's words with one of its passages given new words, or taken out where `note` is null.
export function rewrittenQuote(quoted: QuotedWords, at: number, note: string | null): string {
  const quotes = note === null ? quoted.quotes.filter((_, place) => place !== at) : quoted.quotes.map((quote, place) => (place === at ? { ...quote, note: note.trim() } : quote));

  return quotedMessage(quoted.words, quotes);
}
