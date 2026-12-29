// The overrun kinds' names in the pack; a kind the pack has no name for shows as the agency names it.
const KIND_LABELS: Readonly<Record<string, string>> = {
  "merge-check": "agents.label.overrun_kind_merge_check",
  build: "agents.label.overrun_kind_build",
  test: "agents.label.overrun_kind_test",
  stage: "agents.label.overrun_kind_stage",
  deploy: "agents.label.overrun_kind_deploy"
};

export function overrunKindName(kind: string, translate: (key: string) => string): string {
  return Object.hasOwn(KIND_LABELS, kind) ? translate(KIND_LABELS[kind]!) : kind;
}
