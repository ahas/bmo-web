import {
  answeringProviders,
  EMPTY_DRAFT,
  guideDraftChange,
  guideFlowFor,
  guideLeavable,
  guideOpens,
  guideRoads,
  guideSteps,
  isGuideStep,
  madeHere,
  needOf,
  platformWorks,
  resumedStep,
  standingKept,
  stepAt,
  supplyNeedOf
} from "#shared/guide";
import { standsOnItsOwnRoad } from "#shared/axes";

import { agency, agencyRoute } from "./agency";
import { userNode } from "./account-service";
import { consoleFeatures } from "./console-features";
import { useWebSql } from "./db";
import { defaultSupervisorMissing } from "./owner";

import type { H3Event } from "h3";
import type { SignedIn } from "./accounts";
import type { GuideAccount, GuideChange, GuideDraft, GuideFlow, GuideKept, GuideProvider, GuideView, SupplyNeed, SupplySourcesRead } from "#shared/guide";

// The start guide on the console's server (docs/web.md, 「The start guide」): each person's progress, kept in
// `web_guides` by their user, and what the agency answers of their chain and the platform's sources, read in their
// own name. Which flow and which steps stand is the shared rules' (#shared/guide); this reads and writes what they
// stand on.

interface GuideRow {
  flow: string;
  step: string;
  need: string | null;
  supply_later: boolean;
  road: string | null;
  finished_at: number | null;
  left_at: number | null;
  draft: unknown;
}

const NEEDS: readonly SupplyNeed[] = ["supplied", "optional", "required"];

// The login in which the administrator put the guide aside, so it does not lead them back until the next one.
const PUT_ASIDE_COOKIE = "bmo-guide-put-aside";

// The login is told apart by when it was made, which a session renewed under another id keeps.
async function loginMark(event: H3Event): Promise<string | null> {
  const { loggedInAt } = await requireUserSession(event);

  return typeof loggedInAt === "number" ? String(loggedInAt) : null;
}

async function putAsideNow(event: H3Event): Promise<boolean> {
  const mark = await loginMark(event);

  return mark !== null && getCookie(event, PUT_ASIDE_COOKIE) === mark;
}

// The draft column holds either the choices of a supervisor still to be made, or the mark that this flow made it.
function draftColumn(value: unknown): { draft: GuideDraft | null; made: boolean } {
  const held: unknown = typeof value === "string" ? JSON.parse(value) : value;

  if (typeof held !== "object" || held === null) return { draft: null, made: false };
  if ((held as { made?: unknown }).made === true) return { draft: null, made: true };

  const change = guideDraftChange(held);

  return { draft: change === null ? null : { ...EMPTY_DRAFT, ...change }, made: false };
}

/** The progress a person keeps, or null where they never opened the guide. */
export async function keptGuide(account: number): Promise<GuideKept | null> {
  const row = (await useWebSql().get(
    "SELECT flow, step, need, supply_later, road, finished_at, left_at, draft FROM web_guides WHERE user_id = $1",
    account
  )) as GuideRow | null;

  if (row === null || (row.flow !== "member" && row.flow !== "platform") || !isGuideStep(row.step)) return null;

  return {
    flow: row.flow,
    step: row.step,
    need: NEEDS.find((one) => one === row.need) ?? null,
    supplyLater: row.supply_later,
    road: row.road,
    finished: row.finished_at !== null,
    left: row.left_at !== null,
    ...draftColumn(row.draft)
  };
}

async function keepGuide(account: number, kept: GuideKept, now: number): Promise<void> {
  await useWebSql().run(
    `INSERT INTO web_guides (user_id, flow, step, need, supply_later, road, finished_at, left_at, updated_at, draft)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)
       ON CONFLICT (user_id) DO UPDATE SET flow = excluded.flow, step = excluded.step, need = excluded.need,
         supply_later = excluded.supply_later, road = excluded.road, finished_at = excluded.finished_at,
         left_at = excluded.left_at, updated_at = excluded.updated_at, draft = excluded.draft`,
    account,
    kept.flow,
    kept.step,
    kept.need,
    kept.supplyLater,
    kept.road,
    kept.finished ? now : null,
    kept.left ? now : null,
    now,
    kept.made ? JSON.stringify({ made: true }) : kept.draft === null ? null : JSON.stringify(kept.draft)
  );
}

/** The person's progress once their guide made the supervisor: the choices dropped and the making behind them. */
export async function guideMadeSupervisor(account: number, now: number = Date.now()): Promise<void> {
  const kept = standingKept(await keptGuide(account), true);

  await keepGuide(
    account,
    {
      ...(kept?.flow === "platform" ? kept : { flow: "platform", need: null, supplyLater: false, road: null }),
      step: "supervisor-persona",
      finished: false,
      left: false,
      draft: null,
      made: true
    },
    now
  );
}

/** What the agency answers of the person's chain, asked in their name; null where it does not answer. */
export async function supplySourcesOf(event: H3Event): Promise<SupplySourcesRead | null> {
  try {
    const answer = await agency(event).GET("/supply-sources");

    if (answer.data === undefined) return null;

    // `localAi` is read as the agency answers it, whether or not the client's types name it yet.
    const read: typeof answer.data & { localAi?: unknown } = answer.data;

    return { personal: read.personal, personalOnly: read.personalOnly, ownSupply: read.ownSupply, localAi: read.localAi === true };
  } catch {
    return null;
  }
}

function numberOrNull(value: unknown): number | null {
  const read = typeof value === "string" ? Number(value) : value;

  return typeof read === "number" && Number.isFinite(read) ? read : null;
}

/** The providers as the guide reads them, asked in the reader's name; none where the agency does not answer. */
async function providersOf(event: H3Event): Promise<GuideProvider[] | null> {
  try {
    const answer = await agency(event).GET("/providers");

    if (answer.data === undefined) return null;

    // A custom provider is the owner's own engine on the registry's road, which no member brings.
    return answer.data.items.filter(standsOnItsOwnRoad).map((one) => ({
      name: one.name,
      enabled: one.enabled,
      gateway: one.gateway,
      registered: one.registered,
      reasonCode: one.reasonCode ?? null,
      keyFile: one.keyFile ?? null
    }));
  } catch {
    return null;
  }
}

/** The platform's Claude accounts as the administrator reads them; null where they could not be read. */
async function platformAccounts(event: H3Event): Promise<GuideAccount[] | null> {
  try {
    const answer = await agency(event).GET("/fallback");

    if (answer.data === undefined) return null;

    return answer.data.accounts.map((one) => ({ enabled: one.enabled, login: one.login, userId: numberOrNull(one.userId) }));
  } catch {
    return null;
  }
}

/** The roads the gateway holds members of. */
async function memberRoads(): Promise<Set<string>> {
  const answer = await agencyRoute<{ items?: { road?: string | null }[] }>("GET", "/gateway-members");

  return new Set((answer.items ?? []).flatMap((one) => (typeof one.road === "string" ? [one.road] : [])));
}

/** Whether the person's machine is attached; a read that fails fails the guide's read. */
async function machineAttached(account: number): Promise<boolean> {
  const machine = await userNode(account);

  return typeof machine.agent === "string" && machine.attached === true;
}

/** Everything one read of the guide stands on. */
interface GuideFacts {
  flow: GuideFlow | null;
  kept: GuideKept | null;
  live: SupplyNeed;
  providers: GuideProvider[] | null;
  // Whether a member may add a local AI of their own now.
  localAi: boolean;
  supervisorMissing: boolean | null;
  platformWorks: boolean | null;
  answering: string[];
}

async function factsOf(event: H3Event, signed: SignedIn): Promise<GuideFacts> {
  const account = signed.id;

  if (account === null) return { flow: null, kept: null, live: "supplied", providers: null, localAi: false, supervisorMissing: null, platformWorks: null, answering: [] };

  const [held, supervisorMissing] = await Promise.all([keptGuide(account), defaultSupervisorMissing()]);

  if (signed.administrator) {
    const providers = await providersOf(event);
    const kept = standingKept(held, supervisorMissing);
    const accounts = providers === null ? null : await platformAccounts(event);
    const read = providers === null || accounts === null ? null : { providers, accounts };
    const works = read === null ? null : platformWorks(read.providers, read.accounts, signed.id);
    const answering = read === null || supervisorMissing !== true ? [] : answeringProviders(read.providers, read.accounts, signed.id);
    const flow = guideFlowFor({ administrator: true, account: true }, kept, works, supervisorMissing);

    return { flow, kept: kept?.flow === flow ? kept : null, live: "supplied", providers, localAi: false, supervisorMissing, platformWorks: works, answering };
  }

  const sources = await supplySourcesOf(event);

  return {
    flow: "member",
    kept: held?.flow === "member" ? held : null,
    live: supplyNeedOf(sources),
    providers: null,
    localAi: sources?.localAi === true,
    supervisorMissing,
    platformWorks: null,
    answering: []
  };
}

async function opensFrom(event: H3Event, facts: GuideFacts): Promise<boolean> {
  return guideOpens(facts.flow, facts.kept, facts.live === "required", facts.supervisorMissing, await putAsideNow(event));
}

/** Whether the guide opens by itself for the reader now, and whether no supervisor stands, read with no more than the gate needs. */
export async function guideOpensFor(event: H3Event, signed: SignedIn): Promise<{ opens: boolean; supervisorMissing: boolean }> {
  const facts = await factsOf(event, signed);

  return { opens: await opensFrom(event, facts), supervisorMissing: facts.supervisorMissing === true };
}

/** The guide as it stands for the reader. */
export async function guideViewOf(event: H3Event, signed: SignedIn): Promise<GuideView> {
  const facts = await factsOf(event, signed);
  const requiredNow = facts.live === "required";
  const need = facts.flow === "member" ? needOf(facts.kept, facts.live) : "supplied";
  const supplyLater = facts.kept?.supplyLater === true && need !== "required";
  const supervisorMissing = facts.supervisorMissing === true;
  const none: GuideView = {
    flow: null,
    steps: [],
    step: null,
    need,
    supplyLater: false,
    road: null,
    roads: [],
    finished: false,
    opens: false,
    leavable: true,
    supervisorMissing,
    draft: null,
    answering: []
  };

  if (facts.flow === null || signed.id === null) return none;

  const [attached, features, providers, members] = await Promise.all([
    facts.flow === "member" ? machineAttached(signed.id) : Promise.resolve(true),
    consoleFeatures(),
    facts.providers ?? providersOf(event),
    memberRoads()
  ]);
  // A member's local AI is offered where the agency says they may add one now: their chain allows it and a PC of their
  // own reaches its address.
  const roads = guideRoads(facts.flow, providers ?? [], members, facts.localAi);
  const steps = guideSteps(facts.flow, {
    need,
    supplyLater,
    machineAttached: attached,
    organisations: features.organizations,
    supervisorMissing: facts.supervisorMissing,
    supplied: suppliedAsBegun(facts.kept, facts.platformWorks),
    made: madeHere(facts.kept)
  });

  return {
    flow: facts.flow,
    steps,
    step: stepAt(steps, resumedStep(facts.kept, facts.supervisorMissing)),
    need,
    supplyLater,
    road: facts.kept?.road ?? null,
    roads,
    finished: facts.kept?.finished === true,
    opens: await opensFrom(event, facts),
    leavable: guideLeavable(facts.flow, requiredNow),
    supervisorMissing,
    draft: supervisorMissing ? (facts.kept?.draft ?? null) : null,
    answering: facts.answering
  };
}

// The platform's supply as the flow began, kept as its need, so connecting one does not take the steps that did from under it.
function suppliedAsBegun(kept: GuideKept | null, works: boolean | null): boolean {
  return kept?.need ? kept.need === "supplied" : works === true;
}

/**
 * A change of the reader's progress: a step reached, a choice of the first supervisor, the supply put off or taken
 * up, the road chosen, the guide finished, put aside or begun again. The first change keeps the flow and the need as they read now. A member who must
 * bring their own and holds none on cannot put it aside.
 */
export async function changeGuide(event: H3Event, signed: SignedIn, change: GuideChange, now: number = Date.now()): Promise<GuideView> {
  const account = signed.id;

  if (account === null) return await guideViewOf(event, signed);

  if (change.restart === true) {
    await useWebSql().run("DELETE FROM web_guides WHERE user_id = $1", account);
    deleteCookie(event, PUT_ASIDE_COOKIE, { path: "/" });

    return await guideViewOf(event, signed);
  }

  const view = await guideViewOf(event, signed);

  if (view.flow === null) return view;

  if (view.step === null) throw new Error(`the guide's ${view.flow} flow stands at no step`);

  const kept: GuideKept = standingKept(await keptGuide(account), view.supervisorMissing) ?? {
    flow: view.flow,
    step: view.step,
    need: view.flow === "member" ? view.need : view.steps.includes("provider") ? "required" : "supplied",
    supplyLater: false,
    road: null,
    finished: false,
    left: false,
    draft: null,
    made: false
  };
  const next: GuideKept = {
    ...kept,
    flow: view.flow,
    step: change.step ?? kept.step,
    // Going to connect another supply brings the supply steps back into a flow that began with one.
    need: view.flow === "platform" && change.step === "provider" ? "required" : kept.need,
    draft: change.draft === undefined ? kept.draft : { ...EMPTY_DRAFT, ...kept.draft, ...change.draft },
    supplyLater: change.supplyLater ?? kept.supplyLater,
    road: change.road === undefined ? kept.road : change.road,
    finished: kept.finished || change.finish === true,
    left: change.leave === true ? view.leavable : change.step === undefined ? kept.left : false
  };

  await keepGuide(account, next, now);

  if (change.leave === true && view.leavable) {
    const mark = await loginMark(event);
    const secure = getRequestURL(event, { xForwardedProto: true }).protocol === "https:";

    if (mark !== null) setCookie(event, PUT_ASIDE_COOKIE, mark, { path: "/", sameSite: "lax", httpOnly: true, secure });
  }

  return await guideViewOf(event, signed);
}

/** The roads whose test the reader may ask: the agency's provider names, the registry's among them. */
export function testedRoad(value: unknown): string | null {
  return typeof value === "string" && /^[a-z][a-z0-9-]{0,63}$/.test(value) ? value : null;
}

