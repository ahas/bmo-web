import { CATALOGUE_CATEGORIES, CATALOGUE_KINDS, PICTURE_TYPES, REGISTRY_VERDICTS, catalogueCompany, catalogueId, linkUnit, pictureHash } from "#shared/app-catalogue";
import { wording } from "#shared/wording";

import { companyMembers, homeUnit, listUnits, listUsers, unitView } from "./account-service";
import { platformAppNames } from "./app-names";
import { catalogueBytes, catalogueRoute, pocketAsk } from "./catalogue-road";
import { serviceOff } from "./console-manifests";
import { readerReach } from "./app-permissions";
import { fail } from "./fail";
import { callerOf } from "./organization";
import { nonEmptyText, nonEmptyTexts, recordOrEmpty } from "#shared/answer-values";

import type { PictureBytes } from "./account-service";
import type { SignedIn } from "./accounts";
import type { AgencyCall } from "./agency";
import type {
  Catalogue,
  CatalogueApp,
  CatalogueCategory,
  CatalogueExtension,
  CatalogueIcon,
  CatalogueKind,
  CatalogueLeftOut,
  CatalogueLesson,
  CatalogueListing,
  CatalogueListingEdit,
  CatalogueNotice,
  CatalogueOrigin,
  CataloguePart,
  CataloguePartRef,
  CataloguePartTool,
  CataloguePartVoice,
  CataloguePicture,
  CataloguePermissions,
  CataloguePreview,
  CataloguePromotion,
  CataloguePublicPage,
  CataloguePublicPlugin,
  PictureType,
  CatalogueRegistry,
  CatalogueRegistryHit,
  CatalogueRegistryHits,
  CatalogueRegistryOrigin,
  CatalogueRegistryPreview,
  RegistryVerdictState,
  CatalogueServer,
  CatalogueSource,
  CatalogueTarget,
  CatalogueVersion,
  PluginKind,
  ShareScope
} from "#shared/app-catalogue";

// The reader's company's catalogue of shared personal apps, read and changed on the tool host
// (`catalogue-road.ts`; docs/web.md, 「App catalogue」; bmo-pocket's `docs/api.md`, 「The catalogue」): asked as
// `service:web` for the account the signed-in login is, so a reader sees and changes what their own account may alone. The names of the people and the units the
// screen shows are read from the account service in the reader's name.

// The refusals of these routes, each with the pack's key for its sentence.
const CALL: AgencyCall = {
  codes: {
    "no-runner": "app_catalogue.error.no_runner",
    "runner-unreached": "app_catalogue.error.unreached",
    "app-refused": "app_catalogue.error.refused",
    "not-found": "app_catalogue.error.not_found",
    "scope-withheld": "app_catalogue.error.scope_withheld",
    "other-company": "app_catalogue.error.other_company",
    "personal-apps-withheld": "app_catalogue.error.make_withheld",
    "permission-withheld": "app_catalogue.error.permission_withheld",
    "install-withheld": "app_catalogue.error.install_withheld",
    recalled: "app_catalogue.error.recalled",
    withdrawn: "app_catalogue.error.withdrawn",
    "awaiting-approval": "app_catalogue.error.awaiting_approval",
    "not-offered": "app_catalogue.error.not_offered",
    "name-taken": "app_catalogue.error.name_taken",
    "translator-unavailable": "app_catalogue.error.translator_unavailable",
    locked: "app_catalogue.error.locked",
    "voice-not-ready": "app_catalogue.error.voice_not_ready",
    "no-speech": "app_catalogue.error.no_speech",
    forbidden: "app_catalogue.error.forbidden",
    "picture-unreadable": "app_catalogue.error.picture_unreadable",
    "picture-too-large": "app_catalogue.error.picture_too_large",
    "picture-too-many": "app_catalogue.error.picture_too_many",
    "picture-missing": "app_catalogue.error.picture_missing",
    "repository-moved": "app_catalogue.error.repository_moved",
    "repository-blocked": "app_catalogue.error.repository_blocked",
    "review-refused": "app_catalogue.error.review_refused",
    "review-unavailable": "app_catalogue.error.review_unavailable",
    "not-installed": "app_catalogue.error.not_installed",
    "registry-detached": "app_catalogue.error.registry_detached",
    "dependency-missing": "app_catalogue.error.dependency_missing",
    "dependency-cycle": "app_catalogue.error.dependency_cycle",
    "dependency-withheld": "app_catalogue.error.dependency_withheld",
    "secret-missing": "app_catalogue.error.secret_missing",
    "upstream-failed": "app_catalogue.error.upstream_failed",
    "no-receiver": "app_catalogue.error.no_receiver"
  },
  detailed: ["review-refused", "app-refused", "dependency-missing", "dependency-cycle", "dependency-withheld"],
  passStatus: [403, 404, 409, 422, 502]
};

// A listing is refused for what it says: a link that is no `https` address, an unknown category.
const LISTING_CALL: AgencyCall = { ...CALL, codes: { ...CALL.codes, "bad-request": "app_catalogue.error.listing_refused", "app-refused": "app_catalogue.error.listing_refused" } };

// A share is refused for what it holds: a persona still naming a placeholder, or an item that is not the reader's own.
const SHARE_CALL: AgencyCall = { ...CALL, codes: { ...CALL.codes, "bad-request": "app_catalogue.error.share_refused" }, passStatus: [400, ...(CALL.passStatus ?? [])] };

// A registry's refusals say what a repository's do not: a page read too often, a skill its gates turn away.
const REGISTRY_CALL: AgencyCall = {
  ...CALL,
  codes: {
    ...CALL.codes,
    "bad-request": "app_catalogue.error.registry_failed",
    "not-found": "app_catalogue.error.registry_missing",
    "rate-limited": "app_catalogue.error.registry_busy"
  }
};

// A preview refuses a skill it cannot read as one whose files fail their check.
const REGISTRY_PREVIEW_CALL: AgencyCall = {
  ...REGISTRY_CALL,
  codes: { ...REGISTRY_CALL.codes, "bad-request": "app_catalogue.error.registry_unread" }
};

// An install waits out the review, and a refused request says which of its files or pins did not hold.
const REGISTRY_INSTALL_CALL: AgencyCall = {
  ...REGISTRY_CALL,
  codes: { ...REGISTRY_CALL.codes, "bad-request": "app_catalogue.error.registry_refused" },
  detailed: [...(REGISTRY_CALL.detailed ?? []), "bad-request"]
};

// The account a login's catalogue is read for: its user's id; a login with no user holds none.
function accountOf(signed: SignedIn): string {
  if (signed.id === null) throw fail(404, wording("app_catalogue.error.no_user"));

  return String(signed.id);
}

// The query naming the company an administrator reads and acts in (bmo-pocket's `docs/api.md`, 「The catalogue」): the
// one their screen asked for, else their home company; empty for anyone else, who is read in their own.
async function companyQuery(signed: SignedIn, asked: unknown): Promise<string> {
  if (!signed.administrator) return "";

  const home = signed.id === null ? null : await homeUnit(String(signed.id)).then((unit) => unit?.company.id ?? null).catch(() => null);
  const company = catalogueCompany(true, asked, home);

  return company === null ? "" : `company=${company}`;
}

// A path with its query, where it has one.
function withQuery(path: string, ...parts: string[]): string {
  const query = parts.filter((part) => part !== "").join("&");

  return query === "" ? path : `${path}?${query}`;
}

/** The app a route's path names, refused where it is no app's id. */
export function catalogueParam(id: string | undefined): string {
  if (id === undefined || !catalogueId(id)) throw fail(400, wording("app_catalogue.error.not_found"));

  return id;
}

// How an MCP item is reached, as the catalogue answers it (its `docs/api.md`, 「catalogue」): `transport` with, for a
// remote server, its `url`, `auth`, `header` and `secret` and, for a local one, its `command`, each null where the
// manifest names none; null where it answers none or one that does not read.
function catalogueServerOf(value: unknown): CatalogueServer | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;

  const raw = value as Record<string, unknown>;

  if (raw.transport === "local") {
    const command = Array.isArray(raw.command) ? raw.command.filter((one): one is string => typeof one === "string") : [];

    return { transport: "local", command };
  }

  const url = nonEmptyText(raw.url);

  if (raw.transport !== "remote" || url === null) return null;

  const auth = raw.auth === "bearer" || raw.auth === "header" ? raw.auth : "none";

  return { transport: "remote", url, auth, header: auth === "header" ? nonEmptyText(raw.header) : null, secret: auth === "none" ? null : nonEmptyText(raw.secret) };
}

// A memory pack as the catalogue answers it, each lesson that reads whole; none where a catalogue answering before packs
// were shown names none.
function lessonsOf(value: unknown): CatalogueLesson[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((one) => {
    const raw = (one ?? {}) as Record<string, unknown>;
    const type = raw.type === "tip" || raw.type === "check" ? raw.type : null;

    if (type === null || typeof raw.key !== "string" || typeof raw.text !== "string") return [];

    const words = (said: unknown) => (Array.isArray(said) ? said.filter((one): one is string => typeof one === "string") : []);

    return [{ key: raw.key, type, text: raw.text, situations: words(raw.situations), matters: words(raw.matters), always: raw.always === true, importance: typeof raw.importance === "number" ? raw.importance : null }];
  });
}

// An extension manifest as the catalogue answers it: what a screen shows the item by and what it says it contributes.
// None where the item carries no manifest, as every item shared before the store opened did.
function extensionOf(value: unknown): CatalogueExtension | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;

  const raw = value as Record<string, unknown>;
  const lists: Record<string, string[]> = {};

  for (const [point, named] of Object.entries((raw.contributes ?? {}) as Record<string, unknown>)) {
    if (Array.isArray(named)) lists[point] = named.filter((one): one is string => typeof one === "string");
  }

  const about: Record<string, Record<string, string>> = {};

  for (const [point, told] of Object.entries(recordOrEmpty(raw.about))) {
    const said = Object.entries(recordOrEmpty(told)).filter((one): one is [string, string] => typeof one[1] === "string" && one[1].trim() !== "");

    if (said.length > 0) about[point] = Object.fromEntries(said);
  }

  return {
    publisher: nonEmptyText(raw.publisher),
    version: nonEmptyText(raw.version),
    iconSvg: nonEmptyText(raw.iconSvg),
    iconName: nonEmptyText(raw.iconName),
    categories: Array.isArray(raw.categories) ? raw.categories.filter((one): one is string => typeof one === "string") : [],
    repository: nonEmptyText(raw.repository),
    engines: Object.fromEntries(Object.entries((raw.engines ?? {}) as Record<string, unknown>).filter(([, one]) => typeof one === "string")) as Record<string, string>,
    dependencies: Array.isArray(raw.dependencies) ? raw.dependencies.filter((one): one is string => typeof one === "string") : [],
    contributes: lists,
    adult: raw.adult === true,
    about
  };
}

// Where an item was installed from a repository, as the catalogue answers it; null for an item a person shared.
function originOf(value: unknown): CatalogueOrigin | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;

  const raw = value as Record<string, unknown>;
  const repository = nonEmptyText(raw.repository);

  if (repository === null) return null;

  // Every install is pinned to a commit; an origin that names none is refused.
  const commit = nonEmptyText(raw.commit);

  if (commit === null) throw new Error(`the catalogue answered no \`commit\` for the origin ${repository}`);

  return {
    repository,
    gitRef: nonEmptyText(raw.gitRef) ?? "HEAD",
    commit,
    upstream: nonEmptyText(raw.upstream),
    waiting: raw.waiting === true
  };
}

// A verdict the console does not know reads as unscanned, never as clean.
function verdictState(value: unknown): RegistryVerdictState {
  return (REGISTRY_VERDICTS as readonly unknown[]).includes(value) ? (value as RegistryVerdictState) : "unscanned";
}

// Where an item was installed from a registry, as the catalogue answers it; null for any other item.
function registryOriginOf(value: unknown): CatalogueRegistryOrigin | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;

  const raw = value as Record<string, unknown>;
  const registry = nonEmptyText(raw.registry);

  if (registry === null) return null;

  const version = nonEmptyText(raw.version);
  const sourceHash = nonEmptyText(raw.sourceHash);

  if (version === null || sourceHash === null) throw new Error(`the catalogue answered no pin for an origin of ${registry}`);

  return {
    registry,
    publisher: nonEmptyText(raw.publisher) ?? "",
    slug: nonEmptyText(raw.slug) ?? "",
    version,
    sourceHash,
    verdict: verdictState(raw.verdict),
    upstream: nonEmptyText(raw.upstream),
    waiting: raw.waiting === true
  };
}

function kindOf(value: unknown): CatalogueKind | null {
  return (CATALOGUE_KINDS as readonly unknown[]).includes(value) ? (value as CatalogueKind) : null;
}

// A record naming no kind, or one the console does not know, is an app; `plugin` holds several.
function pluginKindOf(value: unknown): PluginKind {
  return value === "plugin" ? "plugin" : (kindOf(value) ?? "app");
}

function permissionsOf(value: unknown): CataloguePermissions {
  const raw = recordOrEmpty(value) as Partial<CataloguePermissions>;

  return { network: Array.isArray(raw.network) ? raw.network : [], secrets: Array.isArray(raw.secrets) ? raw.secrets : [] };
}

function toolsOf(value: unknown): CataloguePartTool[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((one) => {
    const raw = recordOrEmpty(one);

    return typeof raw.name === "string" ? [{ name: raw.name, title: nonEmptyText(raw.title), description: nonEmptyText(raw.description) ?? "" }] : [];
  });
}

// What a voice is shown by, its terms' address kept only over https.
function voiceOf(value: unknown): CataloguePartVoice | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;

  const raw = value as Record<string, unknown>;
  const files = (Array.isArray(raw.files) ? raw.files : []).flatMap((one) => {
    const file = recordOrEmpty(one);

    return typeof file.name === "string" && typeof file.bytes === "number" ? [{ name: file.name, bytes: file.bytes }] : [];
  });

  return {
    speaks: nonEmptyText(raw.speaks) ?? "",
    source: nonEmptyText(raw.source) ?? "",
    license: nonEmptyText(raw.license) ?? "",
    licenseUrl: linkOf(raw.licenseUrl),
    files,
    repository: nonEmptyText(raw.repository)
  };
}

// What a plugin holds. A record from before plugins names no parts: it holds the one item its old fields tell of.
function partsOf(value: unknown, sole: () => CataloguePart): CataloguePart[] {
  const listed = (Array.isArray(value) ? value : []).flatMap((one): CataloguePart[] => {
    const raw = recordOrEmpty(one);
    const kind = kindOf(raw.kind);

    if (kind === null || typeof raw.name !== "string") return [];

    return [
      {
        kind,
        name: raw.name,
        path: nonEmptyText(raw.path) ?? "",
        titles: nonEmptyTexts(raw.titles),
        descriptions: nonEmptyTexts(raw.descriptions),
        permissions: permissionsOf(raw.permissions),
        tools: toolsOf(raw.tools),
        hooks: Array.isArray(raw.hooks) ? raw.hooks.filter((hook): hook is string => typeof hook === "string") : [],
        server: kind === "mcp" ? catalogueServerOf(raw.server) : null,
        voice: kind === "voice" ? voiceOf(raw.voice) : null,
        piece: nonEmptyText(raw.piece)
      }
    ];
  });

  // A built-in's app stands at the apps point and the tools point alike, and is one item.
  const single = listed.filter((part, at) => listed.findIndex((other) => other.kind === part.kind && other.name === part.name) === at);

  return single.length > 0 ? single : [sole()];
}

function solePart(
  kind: PluginKind,
  name: string,
  titles: Record<string, string>,
  descriptions: Record<string, string>,
  permissions: unknown,
  server: CatalogueServer | null
): CataloguePart {
  return { kind: kind === "plugin" ? "app" : kind, name, path: "", titles, descriptions, permissions: permissionsOf(permissions), tools: [], hooks: [], server, voice: null, piece: null };
}

function leftOutOf(value: unknown): CatalogueLeftOut[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((one) => {
    const raw = recordOrEmpty(one);

    return typeof raw.kind === "string" && typeof raw.name === "string" ? [{ kind: raw.kind, name: raw.name, path: nonEmptyText(raw.path) ?? "" }] : [];
  });
}

function iconOf(svg: unknown, name: unknown, picture?: unknown): CatalogueIcon | null {
  const icon = { svg: nonEmptyText(svg), name: nonEmptyText(name), picture: pictureOf(picture) };

  return icon.svg === null && icon.name === null && icon.picture === null ? null : icon;
}

function pictureTypeOf(value: unknown): PictureType | null {
  return PICTURE_TYPES.find((type) => type === value) ?? null;
}

// A picture as the catalogue names one; none where its hash or type does not read.
function pictureOf(value: unknown): CataloguePicture | null {
  const raw = recordOrEmpty(value);
  const type = pictureTypeOf(raw.type);
  const side = (said: unknown) => (typeof said === "number" && said > 0 ? said : null);

  return pictureHash(raw.sha256) && type !== null ? { sha256: raw.sha256, type, width: side(raw.width), height: side(raw.height) } : null;
}

// A publisher's link is opened from a plugin's page only over https.
function linkOf(value: unknown): string | null {
  const url = nonEmptyText(value);

  return url !== null && URL.parse(url)?.protocol === "https:" ? url : null;
}

// A plugin's listing; an icon it does not carry is the one its extension manifest names.
function listingOf(value: unknown, extension: CatalogueExtension | null): CatalogueListing {
  const raw = recordOrEmpty(value);
  const icon = recordOrEmpty(raw.icon);
  const links = recordOrEmpty(raw.links);

  return {
    category: (CATALOGUE_CATEGORIES as readonly unknown[]).includes(raw.category) ? (raw.category as CatalogueCategory) : null,
    details: nonEmptyTexts(raw.details),
    icon: iconOf(icon.svg, icon.name, icon.picture) ?? iconOf(extension?.iconSvg, extension?.iconName),
    pictures: (Array.isArray(raw.pictures) ? raw.pictures : []).flatMap((one) => pictureOf(one) ?? []),
    links: { documentation: linkOf(links.documentation), support: linkOf(links.support), website: linkOf(links.website), privacy: linkOf(links.privacy) },
    developer: nonEmptyText(raw.developer)
  };
}

// When a plugin was first shared: what the catalogue records, else its earliest version's time.
function sharedAtOf(value: unknown, versions: CatalogueVersion[]): number | null {
  if (typeof value === "number" && value > 0) return value;

  const times = versions.map((version) => version.sharedAt).filter((time) => time > 0);

  return times.length > 0 ? Math.min(...times) : null;
}

/** A shared item as the catalogue answers it, read with what a record written before the catalogue held kinds,
 * languages and memory packs lacks: an app, its maker's text alone, nothing the reader may translate, no server and
 * no lessons. */
export function catalogueAppOf(value: CatalogueApp): CatalogueApp {
  const raw = value as Partial<CatalogueApp> & Record<string, unknown>;
  const kind = pluginKindOf(raw.kind);
  const titles = nonEmptyTexts(raw.titles);
  const descriptions = nonEmptyTexts(raw.descriptions);
  const server = kind === "mcp" ? catalogueServerOf(raw.server) : null;
  const extension = extensionOf(raw.extension);
  const sole = (permissions: unknown) => () => solePart(kind, value.name, titles, descriptions, permissions, server);
  const versions = (Array.isArray(raw.versions) ? raw.versions : []).map((one) => {
    const version = one as CatalogueVersion;

    return { ...version, memories: lessonsOf(version.memories), parts: partsOf(version.parts, sole(version.permissions)), leftOut: leftOutOf(version.leftOut) };
  });
  const may = (raw.may ?? {}) as Partial<CatalogueApp["may"]>;

  return {
    ...value,
    kind,
    language: typeof raw.language === "string" && raw.language !== "" ? raw.language : null,
    // A built-in's titles are its names in each language; left as titles they would stand for a text of its own in that
    // language and blank its description.
    titles: raw.builtIn === true ? {} : titles,
    descriptions,
    machine: Array.isArray(raw.machine) ? raw.machine.filter((one): one is string => typeof one === "string") : [],
    names: raw.builtIn === true ? platformAppNames(value.name, titles) : {},
    server,
    parts: partsOf(raw.parts, sole(raw.permissions)),
    leftOut: leftOutOf(raw.leftOut),
    listing: listingOf(raw.listing, extension),
    sharedAt: sharedAtOf(raw.sharedAt, versions),
    extension,
    builtIn: raw.builtIn === true,
    on: typeof raw.on === "boolean" ? raw.on : null,
    origin: originOf(raw.origin),
    registryOrigin: registryOriginOf(raw.registryOrigin),
    memories: lessonsOf(raw.memories),
    versions,
    may: { ...value.may, translate: may.translate === true, text: may.text === true, turnOnOwn: may.turnOnOwn === true }
  };
}

interface PocketCatalogue {
  company: string;
  ceiling: ShareScope[];
  apps: CatalogueApp[];
  notices: CatalogueNotice[];
  seenAt?: number | null;
}

// The names of the makers among the reader's company's members, and of the units the reader's controls name.
async function namesOf(read: PocketCatalogue, signed: SignedIn): Promise<{ people: Record<string, string>; units: Record<string, string> }> {
  const caller = callerOf(signed);
  const members = await companyMembers(null, caller);
  const people = Object.fromEntries(members.map((member) => [String(member.user), member.name]));
  const linked = new Set(read.apps.flatMap((app) => [...app.may.turnOn, ...app.may.recall]).map(linkUnit).filter((unit): unit is number => unit !== null));
  const units = Object.fromEntries(
    await Promise.all(
      [...linked].map(async (unit) => [String(unit), (await unitView(unit)).name] as const)
    )
  );

  return { people, units };
}

/** The reader's company's catalogue as they see it, with the names it mentions; for the administrator, the company
 * `asked` names, else their home company. */
export async function readCatalogue(signed: SignedIn, asked?: unknown): Promise<Catalogue> {
  const path = withQuery(`/catalogue/${accountOf(signed)}`, await companyQuery(signed, asked));
  const [read, reach] = await Promise.all([catalogueRoute<PocketCatalogue>(signed, "GET", path, undefined, CALL), readerReach(signed)]);

  return {
    company: read.company,
    me: accountOf(signed),
    ceiling: read.ceiling,
    // A built-in app switched off for the whole deployment is offered to nobody.
    apps: read.apps.map(catalogueAppOf).filter((app) => !(app.builtIn && serviceOff(app.name))),
    notices: read.notices,
    seenAt: read.seenAt ?? null,
    reach,
    ...(await namesOf(read, signed))
  };
}

/** A version's source, the newest where none is named. */
export async function catalogueSource(signed: SignedIn, id: string, version: string | null, asked?: unknown): Promise<CatalogueSource> {
  const named = version === null ? "" : `version=${encodeURIComponent(version)}`;
  const path = withQuery(`/catalogue/${accountOf(signed)}/apps/${id}/source`, named, await companyQuery(signed, asked));

  return await catalogueRoute<CatalogueSource>(signed, "GET", path, undefined, CALL);
}

/** What a share names: the plugin, or with no `parts` the one item of that name and `kind` (`app` covering a personal
 * app and an MCP server). */
export interface CatalogueShare {
  name: string;
  targets: CatalogueTarget[];
  kind?: "app" | "skill";
  parts?: CataloguePartRef[];
  listing?: CatalogueListingEdit;
  language?: string;
}

/** A plugin of the reader's own items shared with the targets named. */
export async function shareApp(signed: SignedIn, body: CatalogueShare): Promise<CatalogueApp> {
  return catalogueAppOf(await catalogueRoute<CatalogueApp>(signed, "POST", `/catalogue/${accountOf(signed)}/apps`, body, SHARE_CALL));
}

/** The acts on one app, each answered with the app as it then stands. */
export type CatalogueAct = "install" | "update" | "uninstall" | "clone" | "withdraw" | "approve" | "promote" | "translate" | "listing" | "recall" | "unit";

/** One act on an app as the reader, its body where it takes one; for the administrator, in the company `asked` names,
 * else their home company. */
export async function actOnApp(
  signed: SignedIn,
  id: string,
  act: CatalogueAct,
  body: Record<string, unknown> = {},
  asked?: unknown
): Promise<CatalogueApp> {
  const base = `/catalogue/${accountOf(signed)}/apps/${id}`;
  const company = await companyQuery(signed, asked);

  if (act === "uninstall") return catalogueAppOf(await catalogueRoute<CatalogueApp>(signed, "DELETE", withQuery(`${base}/install`, company), undefined, CALL));

  if (act === "unit") {
    const unit = Number(body.unit);

    if (!Number.isInteger(unit)) throw fail(400, wording("app_catalogue.error.not_found"));

    return catalogueAppOf(await catalogueRoute<CatalogueApp>(signed, "POST", withQuery(`${base}/units/${unit}`, company), { on: body.on === true, lock: body.lock === true }, CALL));
  }

  // An update of a plugin a public list names waits for its review.
  const call = act === "listing" ? LISTING_CALL : { ...CALL, long: act === "update" };

  return catalogueAppOf(await catalogueRoute<CatalogueApp>(signed, "POST", withQuery(`${base}/${act}`, company), body, call));
}

/** The handler of one act a route's path names on a shared app, its body handed on and the company its query names. */
export function appActHandler(act: Exclude<CatalogueAct, "uninstall" | "unit">) {
  return defineEventHandler(async (event): Promise<CatalogueApp> => {
    const id = catalogueParam(getRouterParam(event, "id"));
    const body = (await readBody<Record<string, unknown>>(event).catch(() => null)) ?? {};

    return await actOnApp(await signedInUser(event), id, act, body, getQuery(event).company);
  });
}

// What both previews show of a plugin not yet kept.
function previewedOf(read: CataloguePreview | CatalogueRegistryPreview) {
  const kind = pluginKindOf(read.kind);
  const extension = extensionOf(read.extension);
  const permissions = permissionsOf(read.permissions);
  const written = (said: unknown) => (typeof said === "string" ? {} : nonEmptyTexts(said));

  return {
    kind,
    readme: typeof read.readme === "string" ? read.readme : null,
    memories: lessonsOf(read.memories),
    extension,
    permissions,
    parts: partsOf(read.parts, () => solePart(kind, read.name, written(read.title), written(read.description), permissions, null)),
    leftOut: leftOutOf(read.leftOut),
    listing: listingOf(read.listing, extension)
  };
}

/** What an item of a GitHub repository is, read and shown with nothing kept: the store's own reading of its manifest,
 * its contributions and its README, which the person confirms before anything is installed (bmo-pocket's `docs/api.md`,
 * 「The catalogue」). */
export async function previewGithub(signed: SignedIn, url: string, asked?: unknown): Promise<CataloguePreview> {
  const body = { url };
  const read = await catalogueRoute<CataloguePreview>(
    signed,
    "POST",
    withQuery(`/catalogue/${accountOf(signed)}/github/preview`, await companyQuery(signed, asked)),
    body,
    CALL
  );

  return {
    ...read,
    ...previewedOf(read),
    reach: await readerReach(signed),
    gitRef: typeof read.gitRef === "string" && read.gitRef !== "" ? read.gitRef : null,
    fileCount: typeof read.fileCount === "number" ? read.fileCount : 0
  };
}

/** The repository an install's body names, with the commit the reader was shown and their language. */
export function installAsked(body: { url?: unknown; commit?: unknown; language?: unknown } | null): { url: string; commit: string | null; language: string | null } {
  const url = typeof body?.url === "string" ? body.url.trim() : "";

  if (url === "") throw createError({ statusCode: 400, statusMessage: "an address is required" });

  const language = typeof body?.language === "string" && body.language !== "" ? body.language : null;
  const commit = typeof body?.commit === "string" && body.commit !== "" ? body.commit : null;

  return { url, commit, language };
}

/** An item of a GitHub repository installed for the reader, refused where the repository no longer stands on the
 * commit they were shown; a repository a public list names is installed once it passes review, on `reviewRoad` where no supervisor can
 * review it. */
export async function installGithub(
  signed: SignedIn,
  url: string,
  pick: { commit: string | null; language: string | null; reviewRoad?: { provider: string; model: string } },
  asked?: unknown
): Promise<CatalogueApp> {
  const body = { url, commit: pick.commit ?? undefined, language: pick.language ?? undefined, reviewRoad: pick.reviewRoad };
  const path = withQuery(`/catalogue/${accountOf(signed)}/github/install`, await companyQuery(signed, asked));
  const call = { ...CALL, long: true };
  // The tool host takes a named person's review road from a platform administrator alone, and this one is the
  // console's choice, so it goes as the console's own.
  const read = await pocketAsk<CatalogueApp>(signed, { method: "POST", path, body, call, unnamed: pick.reviewRoad !== undefined });

  return catalogueAppOf(read);
}

// What the public search may be asked, as the screen's address and the catalogue name each.
const PUBLIC_QUERY = ["q", "category", "contents", "sort", "adult", "cursor"] as const;

/** A page of the plugins the public lists name, searched and sorted by what `asked` names (bmo-pocket's `docs/api.md`,
 * 「The public lists」). */
export async function searchPublicPlugins(signed: SignedIn, asked: Record<string, unknown>): Promise<CataloguePublicPage> {
  const named = PUBLIC_QUERY.flatMap((name) => {
    const value = asked[name];

    return typeof value === "string" && value !== "" ? [[name, value]] : [];
  });
  const path = withQuery(`/catalogue/${accountOf(signed)}/public`, new URLSearchParams(named).toString(), await companyQuery(signed, asked.company));

  const page = await catalogueRoute<CataloguePublicPage>(signed, "GET", path, undefined, CALL);

  return { ...page, items: page.items.map((item) => ({ ...item, icon: publicIconOf(item.icon) })) };
}

// A public plugin's icon file as the list names it; none where an entry names none that reads.
function publicIconOf(value: unknown): CataloguePublicPlugin["icon"] {
  const raw = recordOrEmpty(value);
  const type = pictureTypeOf(raw.type);

  return pictureHash(raw.sha256) && type !== null && typeof raw.path === "string" ? { path: raw.path, sha256: raw.sha256, type } : null;
}

/** One picture of a shared app, for a reader who sees it, or with no app one a preview or a public list named: its type
 * and bytes as the catalogue keeps them (bmo-pocket's `docs/api.md`, 「The catalogue」). */
export async function cataloguePicture(signed: SignedIn, app: string | null, sha256: string, asked?: unknown): Promise<PictureBytes> {
  const base = `/catalogue/${accountOf(signed)}/${app === null ? "public" : `apps/${app}`}`;
  const answer = await catalogueBytes(signed, withQuery(`${base}/pictures/${sha256}`, await companyQuery(signed, asked)));
  const type = pictureTypeOf(answer.headers.get("content-type"));

  if (!answer.ok || type === null) throw fail(answer.status === 404 ? 404 : 502, wording("app_catalogue.error.picture_unread"));

  return { bytes: new Uint8Array(await answer.arrayBuffer()), type };
}

// A registry's path under the reader's catalogue, with the company an administrator acts in.
async function registryPath(signed: SignedIn, rest: string, asked: unknown, ...query: string[]): Promise<string> {
  return withQuery(`/catalogue/${accountOf(signed)}/registries${rest}`, ...query, await companyQuery(signed, asked));
}

/** The registry a route's path names, refused where it is no registry's id. */
export function registryParam(id: string | undefined): string {
  if (id === undefined || !/^[a-z0-9_-]+$/.test(id)) throw fail(404, wording("app_catalogue.error.registry_missing"));

  return id;
}

/** The outside registries attached to the store for the reader (bmo-pocket's `docs/api.md`, 「The catalogue」). */
export async function listRegistries(signed: SignedIn, asked?: unknown): Promise<CatalogueRegistry[]> {
  const read = await catalogueRoute<{ items?: CatalogueRegistry[] }>(signed, "GET", await registryPath(signed, "", asked), undefined, REGISTRY_CALL);

  return read.items ?? [];
}

/** A registry's skills for a search, or its most downloaded ones for none. */
export async function searchRegistry(signed: SignedIn, registry: string, q: string, cursor: string | null, asked?: unknown): Promise<CatalogueRegistryHits> {
  const query = new URLSearchParams({ q, ...(cursor === null ? {} : { cursor }) }).toString();
  const path = await registryPath(signed, `/${registry}/search`, asked, query);
  const read = await catalogueRoute<{ items?: CatalogueRegistryHit[]; nextCursor?: string | null }>(signed, "GET", path, undefined, REGISTRY_CALL);

  return { items: (read.items ?? []).map((hit) => ({ ...hit, version: nonEmptyText(hit.version) })), nextCursor: nonEmptyText(read.nextCursor) };
}

/** A registry's skill read and shown with nothing kept, the newest version where none is named. */
export async function previewRegistry(
  signed: SignedIn,
  registry: string,
  pick: { publisher: string; slug: string },
  asked?: unknown
): Promise<CatalogueRegistryPreview> {
  const path = await registryPath(signed, `/${registry}/preview`, asked);
  const read = await catalogueRoute<CatalogueRegistryPreview>(signed, "POST", path, pick, REGISTRY_PREVIEW_CALL);

  return { ...read, ...previewedOf(read), reach: await readerReach(signed), verdict: { ...read.verdict, state: verdictState(read.verdict.state) } };
}

/** A registry's skill installed at the version and source hash its reader was shown, once it passes the gates. */
export async function installRegistry(
  signed: SignedIn,
  registry: string,
  pick: { publisher: string; slug: string; version: string; sourceHash: string; language?: string },
  asked?: unknown
): Promise<CatalogueApp> {
  const path = await registryPath(signed, `/${registry}/install`, asked);

  return catalogueAppOf(await catalogueRoute<CatalogueApp>(signed, "POST", path, pick, { ...REGISTRY_INSTALL_CALL, long: true }));
}

/** A built-in extension switched off or on for the reader, or for a unit they head. */
export async function switchBuiltin(signed: SignedIn, name: string, on: boolean, unit: number | null, asked?: unknown): Promise<CatalogueApp> {
  const read = await catalogueRoute<CatalogueApp>(
    signed,
    "POST",
    withQuery(`/catalogue/${accountOf(signed)}/builtins/${encodeURIComponent(name)}`, await companyQuery(signed, asked)),
    { on, unit: unit ?? undefined },
    CALL
  );

  return catalogueAppOf(read);
}

/** The reader's looking at what was shared with them kept. */
export async function catalogueSeen(signed: SignedIn, asked?: unknown): Promise<{ at: number }> {
  return await catalogueRoute<{ at: number }>(signed, "POST", withQuery(`/catalogue/${accountOf(signed)}/seen`, await companyQuery(signed, asked)), {}, CALL);
}

/** Every company's requests to make a shared app a platform app, for the administrator, the company and the asker
 * named as the account service names them. */
export async function cataloguePromotions(signed: SignedIn): Promise<CataloguePromotion[]> {
  const items = (await catalogueRoute<{ items?: Omit<CataloguePromotion, "companyName" | "byName">[] }>(signed, "GET", "/catalogue-promotions", undefined, CALL)).items ?? [];
  const caller = callerOf(signed);
  const [users, units] = await Promise.all([listUsers(caller).catch(() => []), listUnits(caller).catch(() => [])]);
  const userNames = new Map(users.map((user) => [user.user, user.fullName || user.name]));
  const unitNames = new Map(units.map((unit) => [String(unit.id), unit.name]));

  return items.map((item) => ({ ...item, companyName: unitNames.get(item.company) ?? item.company, byName: userNames.get(item.by) ?? item.by }));
}

// --- A company's shared app on a unit's row of the organisation screen's apps tab ---

// The id the company's catalogue keeps a shared app under, as the reader reads it there.
async function catalogueIdOf(signed: SignedIn, key: string, company: number): Promise<string> {
  const path = withQuery(`/catalogue/${accountOf(signed)}`, await companyQuery(signed, String(company)));
  const read = await catalogueRoute<PocketCatalogue>(signed, "GET", path, undefined, CALL);
  const id = read.apps.find((app) => app.key === key)?.id;

  if (id === undefined) throw fail(404, wording("app_catalogue.error.not_found"));

  return id;
}

/** The company's shared items by their key on the delegation chain, as the reader reads the company's catalogue; none
 * where the reader holds no user. A catalogue that cannot be read is thrown. */
export async function companyPlugins(signed: SignedIn, company: number): Promise<Map<string, CatalogueApp>> {
  if (signed.id === null) return new Map();

  const path = withQuery(`/catalogue/${accountOf(signed)}`, await companyQuery(signed, String(company)));
  const read = await catalogueRoute<PocketCatalogue>(signed, "GET", path, undefined, CALL);

  return new Map(read.apps.map(catalogueAppOf).map((app) => [app.key, app]));
}

/** As `companyPlugins`, none where the catalogue cannot be read: for a row that stands without it. */
export async function sharedItems(signed: SignedIn, company: number): Promise<Map<string, CatalogueApp>> {
  try {
    return await companyPlugins(signed, company);
  } catch {
    return new Map();
  }
}

/** A company's shared app turned on for a unit, locked below where `lock` says, so every PC under the
 * unit installs a copy (docs/web.md, 「System and organisation」, the apps tab). */
export async function turnOnSharedApp(signed: SignedIn, unit: number, company: number, key: string, lock: boolean): Promise<void> {
  await actOnApp(signed, await catalogueIdOf(signed, key, company), "unit", { unit, on: true, lock }, String(company));
}

/** A company's shared app recalled at a unit: its offer off and locked there, and every copy under it
 * taken off its PC. */
export async function recallSharedApp(signed: SignedIn, unit: number, company: number, key: string): Promise<void> {
  await actOnApp(signed, await catalogueIdOf(signed, key, company), "recall", { unit }, String(company));
}
