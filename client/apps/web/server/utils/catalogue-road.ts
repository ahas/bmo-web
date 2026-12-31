import { CONTROL_UNREACHABLE } from "#shared/config";
import { wording } from "#shared/wording";

import { agencyCall, agencyRoute } from "./agency";
import { fail } from "./fail";
import { ownerHeaders } from "./owner-key";
import { roadFetch } from "./road";
import { unitAt, unitBytes, unitHeaders } from "./units";

import type { SignedIn } from "./accounts";
import type { AgencyCall } from "./agency";

// The road to the marketplace (docs/web.md, 「App catalogue」): the tool host is asked, for the reader named in its
// owner headers, and the agency only where the tool host says it does not serve the catalogue yet. Both answers come
// before anything is done, so nothing is done twice.

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** One ask of the tool host. `unnamed` sends it as the console's own, naming no person. */
export interface CatalogueAsk {
  method: Method;
  path: string;
  body?: unknown;
  call?: AgencyCall;
  unnamed?: boolean;
}

// The tool host's code for a failure of its own, which the agency codes otherwise.
const POCKET_CODES: Readonly<Record<string, string>> = { failed: "agents.error.agency_failed" };

function notServed(status: number, code: unknown): code is string {
  return (status === 404 && code === "no-route") || (status === 503 && code === "no-receiver");
}

// The route without the account or the query, which the log keeps out.
function logFallback(method: Method, path: string, code: string): void {
  const route = path.split("?", 1)[0]!.replace(/^\/catalogue\/\d+/, "/catalogue/{account}");

  console.warn(`catalogue: the tool host answered ${code} to ${method} ${route}; asked of the agency`);
}

function pocketUnit() {
  const unit = unitAt("POCKET");

  if (unit === null) throw fail(503, wording(CONTROL_UNREACHABLE));

  return unit;
}

/** One ask of the tool host, `elsewhere` run in its place where the tool host does not serve the catalogue. */
export async function pocketFirst<T>(signed: SignedIn, asked: CatalogueAsk, elsewhere: () => Promise<T>): Promise<T> {
  const unit = pocketUnit();
  const { method, path, body, call = {}, unnamed = false } = asked;
  const { long = false, ...answering } = call;
  let response: Response;

  try {
    response = await roadFetch(`${unit.address}${path}`, {
      method,
      headers: { ...unitHeaders(unit), ...(unnamed ? {} : ownerHeaders(signed)), accept: "application/json", ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      // Bun's fetch gives up after five minutes unless told not to.
      ...(long ? { timeout: false } : {})
    });
  } catch {
    throw fail(503, wording(CONTROL_UNREACHABLE));
  }

  const parsed: unknown = await response.json().catch(() => undefined);
  const refusal = (parsed ?? {}) as { code?: string; error?: string; field?: string };

  if (notServed(response.status, refusal.code)) {
    logFallback(method, path, refusal.code);

    return await elsewhere();
  }

  const answered = response.ok ? { data: parsed as T, response } : { error: refusal, response };

  return await agencyCall<T, typeof refusal>(Promise.resolve(answered), { ...answering, codes: { ...POCKET_CODES, ...answering.codes } });
}

/** A catalogue route both roads serve by one path. */
export async function catalogueRoute<T>(signed: SignedIn, method: Method, path: string, body?: unknown, call: AgencyCall = {}): Promise<T> {
  return await pocketFirst(signed, { method, path, body, call }, () => agencyRoute<T>(method, path, body, call));
}

/** A catalogue picture's bytes, as whichever road serves the catalogue answers them. */
export async function catalogueBytes(signed: SignedIn, path: string): Promise<Response> {
  const answer = await unitBytes("POCKET", path, { headers: ownerHeaders(signed) });

  if (answer.ok) return answer;

  const code: unknown = (await answer.clone().json().catch(() => null))?.code;

  if (!notServed(answer.status, code)) return answer;

  logFallback("GET", path, code);

  return await unitBytes("AGENCY", path);
}
