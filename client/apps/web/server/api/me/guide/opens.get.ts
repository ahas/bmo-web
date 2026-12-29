import { guideOpensFor } from "../../../utils/guides";

// Whether the start guide opens by itself for the signed-in reader (docs/web.md, 「The start guide」): a member whose own
// supply is required and holds none on, or the administrator while no supervisor stands or their flow is neither
// finished nor put aside. Whether no supervisor stands is answered to every reader beside it.
export default defineEventHandler(async (event): Promise<{ opens: boolean; supervisorMissing: boolean }> => {
  return await guideOpensFor(event, await signedInUser(event));
});
