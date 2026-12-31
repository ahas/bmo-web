// The tool host's stand-in: the marketplace it serves the console. Its plugins are the personas' (./personas.ts), and
// each call is named on the harness's output, so a run shows the screens were served by this road.

import { agencySettings } from "./agency-answers";
import { answerPersonas } from "./personas";
import type { UnitAnswer } from "./state";

export const pocketUnit: UnitAnswer = async (path, request) => {
  if (!path.startsWith("/catalogue")) return null;

  console.log(`pocket stand-in: ${request.method} ${path}`);

  if (path === "/catalogue-promotions") return Response.json({ items: [] });
  if (path === "/catalogue-lists") {
    if (request.method === "PUT") agencySettings.catalogueIndexes = (await request.json()) as typeof agencySettings.catalogueIndexes;

    return Response.json(agencySettings.catalogueIndexes);
  }

  return await answerPersonas(path, request);
};
