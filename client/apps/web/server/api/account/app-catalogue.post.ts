import { TEXT_LOCALES, pluginName } from "#shared/app-catalogue";
import { personalAppName } from "#shared/personal-apps";
import { skillName } from "#shared/personal-skills";
import { wording } from "#shared/wording";

import { shareApp } from "../../utils/app-catalogue";
import { fail } from "../../utils/fail";

import type { CatalogueApp, CatalogueListingEdit, CataloguePartRef, CatalogueTarget } from "#shared/app-catalogue";

// What a shared persona or voice is called and described by, each left out where nothing is written.
function namedBy(title: unknown, description: unknown): { title?: string; description?: string } {
  return {
    ...(typeof title === "string" && title.trim() !== "" ? { title } : {}),
    ...(typeof description === "string" && description.trim() !== "" ? { description } : {})
  };
}

function partRef(value: unknown): CataloguePartRef {
  const { kind, name, text, title, description } = (value ?? {}) as { kind?: unknown; name?: unknown; text?: unknown; title?: unknown; description?: unknown };

  if ((kind === "app" || kind === "mcp") && typeof name === "string" && personalAppName(name)) return { kind, name };
  if (kind === "skill" && typeof name === "string" && skillName(name)) return { kind, name };
  if (kind === "voice" && typeof name === "string" && skillName(name)) return { kind, name, ...namedBy(title, description) };
  if (kind === "persona" && typeof name === "string" && skillName(name) && typeof text === "string" && text.trim() !== "") return { kind, name, text, ...namedBy(title, description) };

  throw fail(400, wording("app_catalogue.error.not_found"));
}

// The signed-in reader's own items shared as one plugin with the targets named (docs/web.md, 「Settings」, the personal
// apps and skills sections' share): the plugin's name and what it holds, or with no `parts` the one item of that name,
// a skill kept at home with `kind` `skill`; its texts in the language the body names where it is one of the console's.
export default defineEventHandler(async (event): Promise<CatalogueApp> => {
  const body = (await readBody<{ name?: unknown; targets?: unknown; kind?: unknown; parts?: unknown; listing?: unknown; language?: unknown }>(event)) ?? {};
  const parts = Array.isArray(body.parts) && body.parts.length > 0 ? body.parts.map(partRef) : undefined;
  const kind = body.kind === "skill" ? "skill" : "app";
  const named = parts !== undefined ? pluginName : kind === "skill" ? skillName : personalAppName;

  if (typeof body.name !== "string" || !named(body.name)) throw fail(400, wording("app_catalogue.error.not_found"));

  const targets = Array.isArray(body.targets) ? (body.targets as CatalogueTarget[]) : [];
  const language = (TEXT_LOCALES as readonly unknown[]).includes(body.language) ? (body.language as string) : undefined;
  const listing = body.listing !== null && typeof body.listing === "object" ? (body.listing as CatalogueListingEdit) : undefined;

  return await shareApp(await signedInUser(event), {
    name: body.name,
    targets,
    ...(parts === undefined ? { kind } : { parts }),
    ...(listing === undefined ? {} : { listing }),
    ...(language === undefined ? {} : { language })
  });
});
