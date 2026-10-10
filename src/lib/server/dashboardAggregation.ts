// The workspace's costs and returns (see workspace.ts), read in parallel.
// Shared by /api/dashboard/summary and /api/dashboard/trends, which used to
// sum across every project the caller owned; there is now one shared
// workspace, so they total that.
import * as costsRepo from './firestore/costs.repo'
import * as returnsRepo from './firestore/returns.repo'

export async function loadAllCostsAndReturns(projectId: string, { from, to }: { from?: string; to?: string }) {
  const [costs, returns] = await Promise.all([
    costsRepo.list(projectId, { from, to }),
    returnsRepo.list(projectId, { from, to }),
  ])
  return { costs, returns }
}
