import { joinURL } from "ufo";

import type { H3Event } from "h3";

// What a talk link's routes hold of a guest (docs/web.md, 「The talk of several」): the seat the guest sat on, in a
// cookie sent to that link's routes alone.

/** A link's token as the receiver makes it. */
export const TALK_TOKEN = /^[0-9a-f]{64}$/;
/** The header the receiver reads a guest's seat secret from. */
export const SEAT_SECRET_HEADER = "talk-seat";
const SEAT_COOKIE = "talk-seat";

export interface GuestSeat {
  seat: number;
  secret: string;
  name: string;
}

/** The seat a request's cookies hold, null where they hold none that reads. */
export function guestSeatOf(cookies: Map<string, string>): GuestSeat | null {
  const held = cookies.get(SEAT_COOKIE);

  return held === undefined ? null : readSeat(held);
}

/** The seat the request's cookie holds, or null. */
export function guestSeatIn(event: H3Event): GuestSeat | null {
  const held = getCookie(event, SEAT_COOKIE);

  return held === undefined ? null : readSeat(held);
}

function readSeat(held: string): GuestSeat | null {
  try {
    const { seat, secret, name } = JSON.parse(held.startsWith("%") ? decodeURIComponent(held) : held) as Partial<GuestSeat>;

    return Number.isSafeInteger(seat) && typeof secret === "string" && typeof name === "string" ? { seat: seat!, secret, name } : null;
  } catch {
    return null;
  }
}

/** The link's token a route's path names, a path naming no token answering as if nothing stood there. */
export function requireTalkToken(event: H3Event): string {
  const token = getRouterParam(event, "token") ?? "";

  if (!TALK_TOKEN.test(token)) throw createError({ statusCode: 404, statusMessage: "Not Found" });

  return token;
}

/** Keeps the guest's seat for this link's routes alone, out of reach of the page's script. */
export function keepGuestSeat(event: H3Event, token: string, held: GuestSeat): void {
  setCookie(event, SEAT_COOKIE, JSON.stringify(held), {
    path: joinURL(useRuntimeConfig(event).app.baseURL, "api/talk-links", token),
    httpOnly: true,
    sameSite: "lax",
    secure: getRequestURL(event, { xForwardedProto: true }).protocol === "https:"
  });
}
