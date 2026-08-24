// Firestore has no cross-project rollups, so this fetches the caller's
// projects, then that project's costs/returns subcollections in parallel,
// and sums in the API layer. Shared by /api/dashboard/summary and
// /api/dashboard/trends.
import * as projectsRepo from './firestore/projects.repo'
import * as costsRepo from './firestore/costs.repo'
import * as returnsRepo from './firestore/returns.repo'

export async function loadAllCostsAndReturns(uid: string, { from, to }: { from?: string; to?: string }) {
  const projects = await projectsRepo.listByOwner(uid)

  const perProject = await Promise.all(
    projects.map(async (project) => {
      const [costs, returns] = await Promise.all([
        costsRepo.list(project.id, { from, to }),
        returnsRepo.list(project.id, { from, to }),
      ])
      return { costs, returns }
    }),
  )

  return {
    costs: perProject.flatMap((p) => p.costs),
    returns: perProject.flatMap((p) => p.returns),
  }
}
