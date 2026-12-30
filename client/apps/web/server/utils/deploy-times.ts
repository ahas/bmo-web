import type { DeployReading } from "./deploy";
import type { StageSeconds } from "#shared/types";

// How long each unit's stages last took, learned from the records of runs that went live: the testbed keeps one
// record a unit, which the next run writes over, so the times stand in this process's memory.

const kept = new Map<string, StageSeconds[string]>();

/** Takes in the stage times of every record of a run that went live and laid something down, and hands back all kept. */
export function rememberStageSeconds(readings: readonly DeployReading[]): StageSeconds {
  for (const { unitName, record } of readings) {
    const ending = record?.ending;

    if (unitName === null || record === null || ending?.outcome !== "live" || record.containedIn !== null) continue;

    const taken = record.stages.map((one, index) => [one.stage, Math.max(0, ((record.stages[index + 1]?.at ?? ending.at) - one.at) / 1000)]);

    kept.set(unitName, { ...kept.get(unitName), ...Object.fromEntries(taken) });
  }

  return Object.fromEntries(kept);
}
