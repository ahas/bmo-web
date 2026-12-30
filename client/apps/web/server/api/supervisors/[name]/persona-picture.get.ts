import { requireOwnSupervisor } from "../../../utils/agent-reach";
import { PICTURE_HEADERS } from "../../../utils/catalogue-picture-route";
import { personaPicture } from "../../../utils/persona-picture";

// The picture of a persona the supervisor may be given, shown beside the offer to wear it. Its address names the item,
// whose picture moves with its plugin's updates, so it is asked again each time.
export default defineEventHandler(async (event): Promise<Response> => {
  const name = axisName(getRouterParam(event, "name"));

  await requireOwnSupervisor(event, name);

  const picture = await personaPicture(await signedInUser(event), name, String(getQuery(event).item ?? ""));

  return new Response(picture.bytes as Uint8Array<ArrayBuffer>, { headers: { "content-type": picture.type, ...PICTURE_HEADERS, "cache-control": "private, no-cache" } });
});
