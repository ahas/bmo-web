import type { Translate } from "./wording";

// The line a send of quoted passages writes over each message's passages, as shapes (docs/web.md, the room screen's
// section on quoting passages): the pack's own line with placeholders where the name, the phrase and the id go. A
// message is read back by the shapes of every pack, so a passage sent in one language still reads as one after the
// reader changes language. Each pack holds two: the line a send writes now, naming the message by its sender and a
// phrase of it as well as its id, and the one it wrote before, naming the id alone, which messages already sent
// still carry.

// The placeholders the shapes are written with; no name, phrase or id a message carries holds them.
export const SOURCE_NAME_HOLE = "\u0001";
export const SOURCE_ID_HOLE = "\u0002";
export const SOURCE_PHRASE_HOLE = "\u0003";

// The source line's shapes in the language `t` speaks.
export function sourceShapes(t: Translate): string[] {
  return [
    t("room.message.quote_source", { name: SOURCE_NAME_HOLE, phrase: SOURCE_PHRASE_HOLE, id: SOURCE_ID_HOLE }),
    t("room.message.quote_source_numbered", { name: SOURCE_NAME_HOLE, id: SOURCE_ID_HOLE })
  ];
}
