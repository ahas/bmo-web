/** The public plugin lists the deployment reads, and the owners and `<owner>/<name>` repositories it leaves out of
 * them (the agency's `docs/api.md`, 「settings」). */
export interface PluginIndexes {
  lists: { address: string; on: boolean }[];
  blocked: string[];
}
