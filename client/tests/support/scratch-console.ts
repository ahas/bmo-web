// What the dev console and the browser tests' console share (docs/checks.md, 「A standing dev console」): the settings
// neither stands without, the preparing of the app and the wait for what they start. A new required setting is added
// here, so both consoles are given it.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const CONSOLE_DIR = join(new URL("../..", import.meta.url).pathname, "apps/web");

/** The chat agent's names a scratch console stands on where its caller names none. */
export const DEFAULT_CHAT_AGENT = { name: "agent-a", label: "Agent A" };

/** What differs from one scratch console to another. */
export interface ScratchStand {
  databaseUrl: string;
  serverPort: number;
  token: string;
  dataDir: string;
  sessionPassword: string;
  serverDir: string;
}

/** The required settings of the account service and of the console; a name `given` holds stands over the default. */
export function scratchSettings(stand: ScratchStand, given: Record<string, string | undefined> = {}) {
  const named = (setting: string, fallback: string): string => given[setting]?.trim() || fallback;

  return {
    server: {
      BMO_WEB_SERVER_DATABASE__URL: stand.databaseUrl,
      BMO_WEB_SERVER_SERVER__TOKEN: stand.token,
      BMO_WEB_SERVER_SERVER__LISTEN: `127.0.0.1:${stand.serverPort}`,
      BMO_WEB_SERVER_NAMES__CHAT_AGENT: named("BMO_WEB_SERVER_NAMES__CHAT_AGENT", DEFAULT_CHAT_AGENT.name)
    },
    console: {
      WEB_DATABASE_URL: stand.databaseUrl,
      WEB_SERVER_ADDRESS: `http://127.0.0.1:${stand.serverPort}`,
      WEB_SERVER_TOKEN: stand.token,
      WEB_DATA_DIR: stand.dataDir,
      NUXT_SESSION_PASSWORD: stand.sessionPassword,
      BMO_WEB_SERVER_DIR: stand.serverDir,
      NUXT_PUBLIC_CHAT_AGENT_NAME: named("NUXT_PUBLIC_CHAT_AGENT_NAME", DEFAULT_CHAT_AGENT.name),
      NUXT_PUBLIC_CHAT_AGENT_LABEL: named("NUXT_PUBLIC_CHAT_AGENT_LABEL", DEFAULT_CHAT_AGENT.label)
    }
  };
}

// The app's tsconfig.json refers to the project configs Nuxt generates into `.nuxt`, and the dev server's transform
// reads them for every file it compiles: a tree holding none yet, as a new worktree does after its install, answers
// every page with a 500 until one is prepared (docs/checks.md, 「The console's production build」).
export async function prepareApp(
  run: (command: string, args: string[], env: Record<string, string>, cwd: string) => Promise<void>,
  env: Record<string, string>
): Promise<void> {
  if (existsSync(join(CONSOLE_DIR, ".nuxt", "tsconfig.app.json"))) return;

  await run("bun", ["--bun", "nuxi", "prepare"], { ...env, BMO_WEB_BUILD_DIR: ".nuxt" }, CONSOLE_DIR);
}

/** One wait for a started process. */
export interface Wait {
  what: string;
  address: string;
  seconds: number;
  /** The log of the process that is waited for. */
  log: string;
  ask?: (signal: AbortSignal) => Promise<Response>;
  stands?: (reply: Response) => boolean;
  /** How long error answers may go on before the wait is given up. */
  errorsForMs?: number;
  everyMs?: number;
}

const LOG_LINES = 40;

/**
 * Waits for a started process to answer. No connection and a 503 are a process still starting; any other error answer
 * that goes on for `errorsForMs` ends the wait with what it said.
 */
export async function answering({
  what,
  address,
  seconds,
  log,
  ask = (signal) => fetch(address, { signal }),
  stands = (reply) => reply.ok,
  errorsForMs = 5000,
  everyMs = 500
}: Wait): Promise<void> {
  const end = Date.now() + seconds * 1000;
  let failingSince: number | null = null;
  let lastStatus: number | null = null;

  while (Date.now() < end) {
    let failure: { status: number; body: string } | null = null;

    try {
      const reply = await ask(AbortSignal.timeout(Math.max(1, end - Date.now())));

      if (stands(reply)) return;
      failure = { status: reply.status, body: await reply.text() };
    } catch {
      // Not listening yet, or cut off at the end of the wait.
    }

    lastStatus = failure?.status ?? lastStatus;

    if (failure === null || failure.status === 503) {
      failingSince = null;
    } else {
      failingSince ??= Date.now();

      if (Date.now() - failingSince >= errorsForMs) {
        const said = messageOf(failure.body) ?? tailOf(log);

        throw new Error(`${what} answers ${failure.status} at ${address}; its log is ${log}\n${said}`);
      }
    }

    await Bun.sleep(everyMs);
  }

  const last = lastStatus === null ? "" : `, its last answer a ${lastStatus}`;

  throw new Error(`${what} did not answer at ${address} within ${seconds}s${last}; its log is ${log}`);
}

// The `message` of a JSON error body, null where the body carries none.
function messageOf(body: string): string | null {
  try {
    const parsed: unknown = JSON.parse(body);

    if (typeof parsed !== "object" || parsed === null || !("message" in parsed)) return null;

    return typeof parsed.message === "string" && parsed.message !== "" ? parsed.message : null;
  } catch {
    return null;
  }
}

export function tailOf(log: string): string {
  if (!existsSync(log)) return "";

  return readFileSync(log, "utf8").trimEnd().split("\n").slice(-LOG_LINES).join("\n");
}
