import { linkRecordIdentities } from "../utils/console-rooms";

// Every account's identity on the record road, stood and linked each time this server starts (docs/accounts.md,
// 「Users and senders」), so an account that stood before the record road reads and speaks in the console as one made
// since does. The receiver and the account service may still be starting when this server does — a redeploy restarts
// them together — so the accounts that failed are tried again on a growing wait until they are linked, and linked
// ones are not repeated. The server's start does not wait for it.

export default defineNitroPlugin(() => {
  void linkRecordIdentities();
});
