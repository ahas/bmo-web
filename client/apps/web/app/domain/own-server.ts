import { ownServerBases, TALK_SCHEME } from "#shared/talk-link";

import { appUrl } from "./urls";

import type { TalkLink } from "#shared/talk-link";

// What a browser does so a person joins a talk from their own server (docs/web.md, 「The talk of several」). The
// other server is asked with no credential and no referrer.

const ASK_WAIT_MS = 5000;
const ADDRESS_KEY = "bmo-own-server";
const REGISTERED_KEY = "bmo-talk-links-registered";

/** What asking a typed address found: `old` is a server that answers but not this question. */
export type OwnServer = { state: "ready"; base: string } | { state: "unreached"; base: string } | { state: "off" | "down" | "old" | "invalid" };

export type MoveCode = { state: "taken"; code: string } | { state: "refused"; sentence: string } | { state: "unreadable" | "unanswered" };

function ask(address: string, init: RequestInit = {}): Promise<Response> {
  return fetch(address, { ...init, credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(ASK_WAIT_MS) });
}

async function connectionAt(base: string): Promise<"on" | "off" | "down" | null> {
  try {
    const answer = await ask(`${base}api/talk-ready`);
    const { connection } = (await answer.json()) as { connection?: unknown };

    return answer.ok && (connection === "on" || connection === "off" || connection === "down") ? connection : null;
  } catch {
    return null;
  }
}

/** Asks each base a typed address may stand for and answers for the first that says how it stands. Keeps nothing. */
export async function findOwnServer(typed: string): Promise<OwnServer> {
  const bases = ownServerBases(typed);

  if (bases.length === 0) return { state: "invalid" };

  const answers = await Promise.all(bases.map(connectionAt));

  for (const [at, connection] of answers.entries()) {
    if (connection === "on") return { state: "ready", base: bases[at]! };
    if (connection !== null) return { state: connection };
  }

  // An opaque request reads nothing, but tells a server that is there from one that is not.
  try {
    await ask(`${bases[0]}api/talk-ready`, { mode: "no-cors" });

    return { state: "old" };
  } catch {
    // Where nothing answered to say which base stands, a bare domain is taken at the default one.
    const [typedBase, defaultBase] = bases as [string, string?];

    return { state: "unreached", base: new URL(typedBase).pathname === "/" ? (defaultBase ?? typedBase) : typedBase };
  }
}

/** A code from the server that made the link, to be taken to one's own. Sent with no body and no header of its own,
 * so the browser asks no leave first, which that server has no route to give. */
export async function takeMoveCode(link: TalkLink): Promise<MoveCode> {
  try {
    const answer = await ask(`${link.base}api/talk-links/${link.token}/moves`, { method: "POST" });

    if (answer.status >= 500) return { state: "unanswered" };

    const { code, message } = (await answer.json()) as { code?: unknown; message?: unknown };

    if (answer.ok && typeof code === "string") return { state: "taken", code };
    if (!answer.ok && typeof message === "string" && message !== "") return { state: "refused", sentence: message };

    return { state: "unreadable" };
  } catch (error) {
    // A body that is no JSON was still an answer.
    return { state: error instanceof SyntaxError ? "unreadable" : "unanswered" };
  }
}

// A browser that refuses storage keeps nothing, and the person is asked again the next time.
function stored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Nothing is kept.
  }
}

/** The address the person chose to keep in this browser, which the pages of this server can read. */
export function keptOwnServer(): string | null {
  return ownServerBases(stored(ADDRESS_KEY) ?? "")[0] ?? null;
}

export function keepOwnServer(base: string): void {
  store(ADDRESS_KEY, base);
}

export function forgetOwnServer(): void {
  store(ADDRESS_KEY, null);
}

export function canRegisterTalkLinks(): boolean {
  return window.isSecureContext && typeof navigator.registerProtocolHandler === "function";
}

/** Asks the browser to open talk links on this server. The browser never says what it answered, so what is kept is
 * that the person asked. */
export function registerTalkLinks(): void {
  if (!canRegisterTalkLinks()) return;

  // Written out, since building it from parts would encode the `%s` the browser fills in.
  navigator.registerProtocolHandler(TALK_SCHEME, `${window.location.origin}${appUrl("/talk/move")}?link=%s`);
  store(REGISTERED_KEY, "yes");
}

export function talkLinksRegistered(): boolean {
  return stored(REGISTERED_KEY) !== null;
}
