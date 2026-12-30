import { addressAsWritten } from "./web-address";

// What a talk's participation link and a typed server address name (docs/web.md, 「The talk of several」).

/** A link's token as the receiver makes it. */
export const TALK_TOKEN = /^[0-9a-f]{64}$/;

/** The address scheme a browser hands a talk link to a person's own server by. */
export const TALK_SCHEME = "web+bmotalk";

export interface TalkLink {
  /** The link itself, with no query and no fragment. */
  link: string;
  /** The console that made it, ending in a slash. */
  base: string;
  token: string;
  host: string;
}

const ADDRESS = /https?:\/\/[^\s<>"'`]+/gi;
const TALK_PATH = /^(.*\/)talk\/([^/]+)$/;
const PLAIN_HOSTS: readonly string[] = ["localhost", "127.0.0.1"];

// The base a console stands under where none other is configured (`nuxt.config.ts`).
const DEFAULT_BASE = "bmo";

function talkLink(address: string): TalkLink | null {
  const url = URL.parse(address);

  if (url === null || url.username !== "" || url.password !== "") return null;
  if (url.protocol !== "https:" && !(url.protocol === "http:" && PLAIN_HOSTS.includes(url.hostname))) return null;

  const [, path, token] = TALK_PATH.exec(url.pathname) ?? [];

  if (path === undefined || token === undefined || !TALK_TOKEN.test(token)) return null;

  const base = `${url.origin}${path}`;

  return { link: `${base}talk/${token}`, base, token, host: url.host };
}

/** The first talk link any words hold, such as a pasted message or what an app shared; null where they hold none. */
export function talkLinkIn(words: string): TalkLink | null {
  for (const [candidate] of words.matchAll(ADDRESS)) {
    const found = talkLink(addressAsWritten(candidate));

    if (found !== null) return found;
  }

  return null;
}

/** The bases to ask at for a typed server address, the likeliest first: the path typed, each above it, the root and
 * the default base. Empty where the words are no web address. */
export function ownServerBases(typed: string): string[] {
  const words = typed.trim();
  const url = words === "" ? null : URL.parse(words.includes("://") ? words : `https://${words}`);

  if (url === null || !["http:", "https:"].includes(url.protocol) || url.username !== "" || url.password !== "") return [];

  const parts = url.pathname.split("/").filter((part) => part !== "");
  const paths = parts.map((_, above) => parts.slice(0, parts.length - above));

  return [...new Set([...paths, [], [DEFAULT_BASE]].map((path) => `${url.origin}/${path.map((part) => `${part}/`).join("")}`))];
}
