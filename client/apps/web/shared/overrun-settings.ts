// The overrun watch's switch and target times (docs/web.md, 「System and organisation」, the developer options tab;
// the agency's `docs/api.md`, 「settings」). Which kinds there are is the agency's to say.

/** One kind of work: the agency's default minutes, the owner's or null, and minutes by repository name. */
export interface OverrunKindLimit {
  kind: string;
  defaultMinutes: number;
  minutes: number | null;
  repositories: Record<string, number>;
}

export interface OverrunSettingsView {
  watch: boolean;
  kinds: OverrunKindLimit[];
}

/** One change: the switch, or the minutes of a kind, on one repository where one is named; null removes them. */
export type OverrunSettingAsk = { watch: boolean } | { kind: string; repository: string | null; minutes: number | null };
