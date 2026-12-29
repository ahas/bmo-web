import type { OverrunKindLimit, OverrunSettingsView } from "#shared/overrun-settings";

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isMinutes = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

function kindLimitOf(value: unknown): OverrunKindLimit[] {
  if (!isObject(value) || typeof value.kind !== "string" || !isMinutes(value.defaultMinutes)) return [];

  const repositories = isObject(value.repositories) ? Object.entries(value.repositories) : [];

  return [
    {
      kind: value.kind,
      defaultMinutes: value.defaultMinutes,
      minutes: isMinutes(value.minutes) ? value.minutes : null,
      repositories: Object.fromEntries(repositories.filter((entry): entry is [string, number] => isMinutes(entry[1])))
    }
  ];
}

// The published agency client names neither field, so each is read off the `GET /settings` answer.
export function overrunSettingsOf(settings: object): OverrunSettingsView {
  const limits: unknown = Reflect.get(settings, "overrunLimits");

  return { watch: Reflect.get(settings, "overrunWatch") === true, kinds: Array.isArray(limits) ? limits.flatMap(kindLimitOf) : [] };
}
