import { CONTROL_UNREACHABLE } from "#shared/config";
import { wording } from "#shared/wording";

import { relayClose, relayedRest, relayMessage, relayOpen } from "./bundle-relay";
import { fail } from "./fail";
import { roadFetch } from "./road";
import { unitAt } from "./units";

import type { H3Event } from "h3";

// Federated rooms as the console serves them (the receiver's `docs/federation.md`): what other servers ask is handed
// to the receiver as it came, and a person's own acts go by the console's routes.

/** The most bytes another server's request carries, the receiver's own bound. */
const BODY_MAX_BYTES = 8 * 1024 * 1024;

// Under the wait a browser asking this server's readiness gives up after, so a silent receiver reads as down.
const SERVER_WAIT_MS = 3000;

// The signature is the other server's own, so the receiver's token and the owner headers never go with it.
const HANDED: readonly string[] = ["authorization", "content-type"];
const ANSWERED: readonly string[] = ["content-type", "content-length", "cache-control", "retry-after"];

/** A request of another server handed to the receiver at the path its signature covers, and the receiver's answer. */
export async function toReceiver(event: H3Event, path: string): Promise<Response> {
  const unit = unitAt("RECEIVER");

  if (unit === null) throw fail(502, wording(CONTROL_UNREACHABLE));

  const method = getMethod(event).toUpperCase();
  const tooLarge = () => createError({ statusCode: 413, statusMessage: "Payload Too Large" });
  let body: Uint8Array<ArrayBuffer> | undefined;

  if (method !== "GET") {
    if (Number(getRequestHeader(event, "content-length") ?? 0) > BODY_MAX_BYTES) throw tooLarge();

    body = new Uint8Array((await readRawBody(event, false)) ?? new Uint8Array());

    if (body.byteLength > BODY_MAX_BYTES) throw tooLarge();
  }

  const headers: Record<string, string> = {};

  for (const name of HANDED) {
    const value = getRequestHeader(event, name);

    if (value !== undefined) headers[name] = value;
  }

  let answer: Response;

  try {
    answer = await roadFetch(`${unit.address}${path}`, { method, headers, body });
  } catch {
    throw fail(502, wording(CONTROL_UNREACHABLE));
  }

  const answered = new Headers();

  for (const name of ANSWERED) {
    const value = answer.headers.get(name);

    if (value !== null) answered.set(name, value);
  }

  return new Response(answer.body, { status: answer.status, headers: answered });
}

/** Whether this server joins talks with other servers: `down` where the receiver does not say. */
export async function federationConnection(): Promise<"on" | "off" | "down"> {
  const unit = unitAt("RECEIVER");

  if (unit === null) return "down";

  try {
    const answer = await roadFetch(`${unit.address}/federation/v1/server`, { signal: AbortSignal.timeout(SERVER_WAIT_MS) });

    if (answer.ok) return "on";

    return ((await answer.json()) as { code?: unknown }).code === "federation-off" ? "off" : "down";
  } catch {
    return "down";
  }
}

/** What another server of a shared room asks, with no sign-in: the receiver judges it by its signature. */
export async function fromServer(event: H3Event): Promise<Response> {
  const rest = relayedRest((getRouterParam(event, "path") ?? "").split("/").filter((part) => part !== ""));

  if (rest === null || rest === "") throw createError({ statusCode: 400, statusMessage: "Bad Request" });

  return await toReceiver(event, `/federation/v1/${rest}`);
}

// The most another server sends before the receiver's socket stands.
const HELD_MAX_BYTES = 1024 * 1024;

/** The socket hooks of another server's talk connection, relayed to the receiver with no credential of this
 * server's: the ticket in the path is the other server's own. */
export const serverSocket = {
  open(peer: Parameters<typeof relayOpen>[0] & { request: { url: string } }): void {
    const unit = unitAt("RECEIVER");
    const path = /\/federation\/v1\/talks\/([^/]+)\/stream\/([^/]+)$/.exec(new URL(peer.request.url, "http://console.invalid").pathname);
    const rest = path === null ? null : relayedRest(["federation", "v1", "talks", path[1]!, "stream", path[2]!]);

    if (unit === null || rest === null) return peer.close(1008, "no such relay");

    const target = new URL(`${unit.address}/${rest}`);

    target.protocol = target.protocol === "https:" ? "wss:" : "ws:";
    relayOpen(peer, target, new Headers(), `${unit.address}/${rest}`);
  },
  message(peer: Parameters<typeof relayMessage>[0], message: { rawData: unknown }): void {
    relayMessage(peer, message.rawData as Parameters<typeof relayMessage>[1], HELD_MAX_BYTES);
  },
  close(peer: Parameters<typeof relayClose>[0], details: { code?: number; reason?: string }): void {
    relayClose(peer, details);
  }
};

/** The receiver's refusals of a person's federated act, each with the pack's sentence. */
export const FEDERATION_CODES: Readonly<Record<string, string>> = {
  "federation-off": "room.error.federation_off",
  "federation-unreached": "room.error.federation_unreached",
  "federation-unknown": "room.error.federation_unknown",
  "federation-denied": "room.error.federation_denied"
};
