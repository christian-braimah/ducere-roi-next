// Decides when the Overview page's AI overview is regenerated, so the model
// is called roughly once a day per project — never per page view:
//   - any period doc or lead outcome it was built from changed → regenerate
//   - the year still has live data coming in and it's a new day → regenerate
//   - otherwise → serve the stored overview
// Complete quarters additionally reuse their stored raw figures (see
// facts.ts), so a closed quarter reads the same until its inputs change.
import { createHash } from 'node:crypto'
import type { AiOverview } from '@/lib/aiOverview/types'
import { AppError } from '../AppError'
import * as periodsService from '../periods.service'
import * as leadOutcomesRepo from '../firestore/leadOutcomes.repo'
import * as overviewNotesRepo from '../firestore/overviewNotes.repo'
import * as aiOverviewsRepo from '../firestore/aiOverviews.repo'
import * as linkedinImportsRepo from '../firestore/linkedinImports.repo'
import { pendingQuarter, quarterRange, todayIso } from '../quarters'
import { buildQuarterFacts } from './facts'
import { generateNarrative } from './narrative'

// Minimum gap between manual regenerations, to stay well inside the
// Gemini free tier's rate limits.
const REGENERATE_COOLDOWN_MS = 5 * 60 * 1000

function sha1(value: unknown): string {
  return createHash('sha1').update(JSON.stringify(value)).digest('hex')
}

export async function getAiOverview({
  uid,
  projectId,
  year: requestedYear,
  force = false,
}: {
  uid: string
  projectId: string
  year: number
  force?: boolean
}): Promise<AiOverview> {
  const today = todayIso()
  if (quarterRange(requestedYear, 1).from > today) throw new AppError(400, `${requestedYear} hasn't started yet`)
  // In early January, Q1 is too new to compare, and Q4 lives in last year's
  // quarters — so last year's overview is shown until Q1's comparison starts.
  const pending = pendingQuarter(today)
  const year = pending?.quarter === 1 && pending.year === requestedYear ? requestedYear - 1 : requestedYear

  // The previous Q4 is included because it's Q1's comparison baseline.
  const [periods, outcomes, stored, linkedinImports, teamNotes] = await Promise.all([
    periodsService.listPeriods(projectId),
    leadOutcomesRepo.getAll(),
    aiOverviewsRepo.get(projectId, year),
    linkedinImportsRepo.listImports(projectId),
    overviewNotesRepo.get(projectId, year),
  ])
  const relevantPeriods = periods.filter((p) => p.id >= `${year - 1}-10` && p.id <= `${year}-12`)
  // Anything besides period docs that feeds the figures: lead outcomes, and
  // when each LinkedIn export was last uploaded (a re-upload replaces it).
  const inputsVersion = sha1({
    outcomes: Object.values(outcomes)
      .map((o) => [o.id, o.outcome, o.outcomeUpdatedAt])
      .sort(),
    linkedin: Object.entries(linkedinImports)
      .map(([kind, imported]) => [kind, imported.uploadedAt])
      .sort(),
  })
  // Team notes change the narrative, not the figures, so they're in the
  // overview's key but not in the raw figures' cache key (inputsVersion).
  const inputsKey = sha1({ relevantPeriods, inputsVersion, teamNotes })
  const yearStillLive = quarterRange(year, 4).to >= today

  if (stored && !force) {
    const inputsUnchanged = stored.inputsKey === inputsKey
    // A stored overview waiting on a pending quarter changes on the day
    // that quarter's comparison starts, so it refreshes daily too.
    const changesDaily = yearStillLive || !!stored.overview.facts.focus.pending
    const freshToday = !changesDaily || stored.dayKey === today
    // A narrative briefly stored as highs/lows (since reverted) has no points list; regenerate it.
    const currentShape = Array.isArray(stored.overview.narrative.points)
    if (inputsUnchanged && freshToday && currentShape) return stored.overview
  }

  if (force && stored && Date.now() - Date.parse(stored.overview.generatedAt) < REGENERATE_COOLDOWN_MS) {
    throw new AppError(429, 'The overview was regenerated a few minutes ago. Try again shortly.')
  }

  const { facts, rawCache } = await buildQuarterFacts({
    uid,
    year,
    periods: relevantPeriods,
    linkedinImports,
    inputsVersion,
    cache: stored?.rawCache ?? {},
  })
  const notesForFocus = teamNotes[facts.focus.key]?.trim() || null
  const { narrative, source, model } = await generateNarrative(facts, notesForFocus)
  const overview: AiOverview = {
    facts,
    narrative,
    teamNotes: notesForFocus,
    source,
    model,
    generatedAt: new Date().toISOString(),
  }

  await aiOverviewsRepo.set(projectId, year, { overview, rawCache, inputsKey, dayKey: today })
  return overview
}
