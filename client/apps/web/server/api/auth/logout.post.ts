import { signOut } from "../../utils/account-service";
import { clearSessionCookie } from "../../utils/session-cookie";

// The seal goes, and the sumida session it held goes with it on the account service.
export default defineEventHandler(async (event): Promise<{ ok: true }> => {
  const session = await getUserSession(event);

  if (session.sid !== undefined) {
    forgetSession(session.sid);
    await signOut(session.sid, browserAddress(event)).catch(() => undefined);
  }

  await clearSessionCookie(event);

  return { ok: true };
});
