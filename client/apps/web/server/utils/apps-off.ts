import { CONSOLE_LANGUAGES } from "#shared/languages";

import { platformAppNames } from "./app-names";
import { standAppsOff } from "./console-manifests";
import { useWebSql } from "./db";

import type { AttachedBundle } from "./console-manifests";
import type { ConsoleRole } from "bmo-ui/shared/console-manifest";

// The console apps switched off for the whole deployment (docs/web.md, 「Screens a unit brings」): one row of
// `web_apps_off` to a service. Switching one off changes what the console shows and nothing else.

export interface OffApp {
  service: string;
  screen: string;
  role: ConsoleRole;
  titles: Record<string, string>;
  icon: string;
}

let held: readonly OffApp[] | null = null;
// Reads run one after another, so one begun before a change never lands over one begun after it.
let reading: Promise<unknown> = Promise.resolve();

/** The apps switched off as last read, none before the first read. */
export function offApps(): readonly OffApp[] {
  return held ?? [];
}

/** Whether the table has been read once since the console started. */
export function appsOffRead(): boolean {
  return held !== null;
}

/** Holds nothing of the table, as a console just started does. */
export function forgetAppsOff(): void {
  held = null;
  standAppsOff([]);
}

/** Reads the apps switched off and takes them down from what the console shows. */
export function readAppsOff(): Promise<readonly OffApp[]> {
  const read = reading.then(async () => {
    const rows = (await useWebSql().all("SELECT service, screen, role, titles, icon FROM web_apps_off ORDER BY service")) as (Omit<OffApp, "titles"> & { titles: string })[];
    const apps = rows.map((row) => ({ ...row, titles: JSON.parse(row.titles) as Record<string, string> }));

    held = apps;
    standAppsOff(apps.map((app) => app.service));

    return apps;
  });

  reading = read.catch(() => {});

  return read;
}

/** Switches a standing bundle's app off; one already off stays as it was. */
export async function switchAppOff(bundle: AttachedBundle): Promise<void> {
  const { manifest } = bundle;
  const names = platformAppNames(manifest.serviceName, {});
  const titles = Object.fromEntries(CONSOLE_LANGUAGES.flatMap((language) => (names[language] === undefined ? [] : [[language, names[language]]])));

  await useWebSql().run("INSERT INTO web_apps_off (service, screen, role, titles, icon, off_at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (service) DO NOTHING", manifest.serviceName, manifest.name, manifest.role, JSON.stringify(titles), manifest.icon, Date.now());
  await readAppsOff();
}

/** Switches a service's app on again; one already on stays so. */
export async function switchAppOn(service: string): Promise<void> {
  await useWebSql().run("DELETE FROM web_apps_off WHERE service = $1", service);
  await readAppsOff();
}
