import { deployJournal, loggedReading, readDeployReadings, standsAsRead } from "../../utils/deploy";

import type { DeployLogLine } from "#shared/types";

// The last lines of one deployment's own log, its deploy unit's journal, for the title bar's popover: the unit the
// `unit` query names, else the shown run's. A record that names no deploy unit has no journal to read.
const LINES = 80;

export default defineEventHandler(async (event): Promise<DeployLogLine[]> => {
  await requireAdministrator(event);

  const readings = readDeployReadings();
  // The query only picks among the records read; what journalctl is handed is the record's own unit.
  const unit = loggedReading(readings, getQuery(event).unit, standsAsRead(readings))?.record?.unit ?? null;

  return unit === null ? [] : deployJournal(unit, LINES);
});
