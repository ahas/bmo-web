// An item's tags, which its `tags` label holds as ids joined by commas (bmo-job's `docs/api.md`, 「Tags」).

export const TAG_LABEL = "tags";

export function tagIdsOf(value: string | null | undefined): string[] {
  return (value ?? "").split(",").map((id) => id.trim()).filter((id) => id !== "");
}
