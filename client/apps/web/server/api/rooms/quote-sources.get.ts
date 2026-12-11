import { CONSOLE_LANGUAGES } from "#shared/languages";
import { sourceShapes } from "#shared/quote-source";
import { wordingIn } from "#shared/wording";

// The source lines a send of quoted passages writes and has written, as shapes in every language the console speaks
// (docs/web.md, the room screen's section on quoting passages): a screen holds only its own language's pack, and reads
// a message back by all of them.
export default defineEventHandler((): string[] => CONSOLE_LANGUAGES.flatMap((language) => sourceShapes(wordingIn(language))));
