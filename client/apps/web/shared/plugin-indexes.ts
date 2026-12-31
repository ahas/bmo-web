/** The public plugin lists the deployment reads, and the owners and `<owner>/<name>` repositories it leaves out of
 * them (bmo-pocket's `docs/api.md`, 「The catalogue」). */
export interface PluginIndexes {
  lists: { address: string; on: boolean }[];
  blocked: string[];
}
