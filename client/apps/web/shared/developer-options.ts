// The developer options: the overrun watch's switch and target times, and the switch that has ended live talks looked
// back over (docs/web.md, 「System and organisation」, the developer options tab; the agency's `docs/api.md`,
// 「settings」). Which kinds there are is the agency's to say.

/** One kind of work: the agency's default minutes, the owner's or null, and minutes by repository name. */
export interface OverrunKindLimit {
  kind: string;
  defaultMinutes: number;
  minutes: number | null;
  repositories: Record<string, number>;
}

export interface DeveloperOptionsView {
  watch: boolean;
  kinds: OverrunKindLimit[];
  liveReview: boolean;
}

/** One change: a switch, or the minutes of a kind, on one repository where one is named; null removes them. */
export type DeveloperOptionAsk = { watch: boolean } | { liveReview: boolean } | { kind: string; repository: string | null; minutes: number | null };
