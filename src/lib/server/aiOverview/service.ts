// Decides when the Overview page's AI overview is regenerated, so the model
// is called roughly once a day per project — never per page view:
//   - any period doc or lead outcome it was built from changed → regenerate
//   - the year still has live data coming in and it's a new day → regenerate
//   - otherwise → serve the stored overview
// Complete quarters additionally reuse their stored raw figures (see
// facts.ts), so a closed quarter reads the same until its inputs change.
import { createHash } from 'node:crypto'
import type { AiOverview, OverviewGranularity } from '@/lib/aiOverview/types'
import { AppError } from '../AppError'
import * as periodsService from '../periods.service'
import * as leadOutcomesRepo from '../firestore/leadOutcomes.repo'
import * as overviewNotesRepo from '../firestore/overviewNotes.repo'
import * as aiOverviewsRepo from '../firestore/aiOverviews.repo'
import * as linkedinImportsRepo from '../firestore/linkedinImports.repo'
import { monthFocus, pendingQuarter, quarterRange, todayIso } from '../quarters'
import { previousPeriodId } from '@/lib/monthRange'
import { buildMonthFacts, buildQuarterFacts } from './facts'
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
  granularity = 'quarter',
  focus: chosen,
  force = false,
}: {
  uid: string
  projectId: string
  year: number
  granularity?: OverviewGranularity
  /** A chosen month ('2026-09') or quarter ('2026-Q3') instead of the latest one. */
  focus?: string
  force?: boolean
}): Promise<AiOverview> {
  const today = todayIso()
  if (granularity === 'month') {
    // The latest month keeps its usual document; another gets its own.
    const latest = monthFocus(today).focus.key
    return getMonthOverview({ uid, projectId, force, focusKey: chosen && chosen !== latest ? chosen : undefined })
  }
  if (chosen) {
    const chosenYear = Number(chosen.slice(0, 4))
    const quarter = Number(chosen.slice(-1))
    const latest = await latestQuarterKey(chosenYear, today)
    if (chosen !== latest) return getChosenQuarterOverview({ uid, projectId, year: chosenYear, quarter, force })
    requestedYear = chosenYear
  }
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

// The month tab's overview: the latest month with enough data against the
// one before (see monthFocus). Same caching rules as the quarterly one, kept
// in its own document; it always has live data, so it refreshes daily.
async function getMonthOverview({
  uid,
  projectId,
  force,
  focusKey,
}: {
  uid: string
  projectId: string
  force: boolean
  focusKey?: string
}): Promise<AiOverview> {
  const today = todayIso()
  const { focus, previous } = focusKey
    ? { focus: { key: focusKey }, previous: { key: previousPeriodId(focusKey) } }
    : monthFocus(today)
  const focusYear = Number(focus.key.slice(0, 4))
  const docId = focusKey ? `month-${focusKey}` : 'month'

  const [periods, outcomes, stored, linkedinImports, teamNotes] = await Promise.all([
    periodsService.listPeriods(projectId),
    leadOutcomesRepo.getAll(),
    aiOverviewsRepo.get(projectId, docId),
    linkedinImportsRepo.listImports(projectId),
    overviewNotesRepo.get(projectId, focusYear),
  ])
  // The focus month, the month before it, and the current month (shown as pending).
  const earliest = previousPeriodId(previous.key)
  const relevantPeriods = periods.filter((p) => p.id > earliest && p.id <= (focusKey ?? today.slice(0, 7)))
  const inputsVersion = sha1({
    outcomes: Object.values(outcomes)
      .map((o) => [o.id, o.outcome, o.outcomeUpdatedAt])
      .sort(),
    linkedin: Object.entries(linkedinImports)
      .map(([kind, imported]) => [kind, imported.uploadedAt])
      .sort(),
  })
  const notesForFocus = teamNotes[focus.key]?.trim() || null
  const inputsKey = sha1({ relevantPeriods, inputsVersion, notesForFocus, focus: focus.key })

  if (stored && !force && stored.inputsKey === inputsKey && stored.dayKey === today) return stored.overview
  if (force && stored && Date.now() - Date.parse(stored.overview.generatedAt) < REGENERATE_COOLDOWN_MS) {
    throw new AppError(429, 'The overview was regenerated a few minutes ago. Try again shortly.')
  }

  const { facts, rawCache } = await buildMonthFacts(
    {
      uid,
      periods: relevantPeriods,
      linkedinImports,
      inputsVersion,
      cache: stored?.rawCache ?? {},
    },
    focusKey,
  )
  const { narrative, source, model } = await generateNarrative(facts, notesForFocus)
  const overview: AiOverview = {
    facts,
    narrative,
    teamNotes: notesForFocus,
    source,
    model,
    generatedAt: new Date().toISOString(),
  }

  await aiOverviewsRepo.set(projectId, docId, { overview, rawCache, inputsKey, dayKey: today })
  return overview
}

// The quarter the year's overview describes by default ('2026-Q3').
async function latestQuarterKey(year: number, today: string): Promise<string> {
  const pending = pendingQuarter(today)
  const quarters = [1, 2, 3, 4].filter((q) => quarterRange(year, q).from <= today)
  const current = quarters[quarters.length - 1] ?? 1
  // Too early to compare the current quarter: the latest is the one before
  // (last year's Q4 in early January).
  if (pending?.year === year && pending.quarter === current) return current > 1 ? `${year}-Q${current - 1}` : `${year - 1}-Q4`
  return `${year}-Q${current}`
}

// A quarter other than the latest, in its own document ('2026-Q2'). Same
// caching as the year's overview.
async function getChosenQuarterOverview({
  uid,
  projectId,
  year,
  quarter,
  force,
}: {
  uid: string
  projectId: string
  year: number
  quarter: number
  force: boolean
}): Promise<AiOverview> {
  const today = todayIso()
  const docId = `${year}-Q${quarter}`
  const [periods, outcomes, stored, linkedinImports, teamNotes] = await Promise.all([
    periodsService.listPeriods(projectId),
    leadOutcomesRepo.getAll(),
    aiOverviewsRepo.get(projectId, docId),
    linkedinImportsRepo.listImports(projectId),
    overviewNotesRepo.get(projectId, year),
  ])
  const relevantPeriods = periods.filter((p) => p.id >= `${year - 1}-10` && p.id <= `${year}-12`)
  const inputsVersion = sha1({
    outcomes: Object.values(outcomes)
      .map((o) => [o.id, o.outcome, o.outcomeUpdatedAt])
      .sort(),
    linkedin: Object.entries(linkedinImports)
      .map(([kind, imported]) => [kind, imported.uploadedAt])
      .sort(),
  })
  const notesForFocus = teamNotes[docId]?.trim() || null
  const inputsKey = sha1({ relevantPeriods, inputsVersion, notesForFocus, focus: docId })
  const stillLive = quarterRange(year, quarter).to >= today

  if (stored && !force && stored.inputsKey === inputsKey && (!stillLive || stored.dayKey === today)) return stored.overview
  if (force && stored && Date.now() - Date.parse(stored.overview.generatedAt) < REGENERATE_COOLDOWN_MS) {
    throw new AppError(429, 'The overview was regenerated a few minutes ago. Try again shortly.')
  }

  const { facts, rawCache } = await buildQuarterFacts({
    uid,
    year,
    focusQuarter: quarter,
    periods: relevantPeriods,
    linkedinImports,
    inputsVersion,
    cache: stored?.rawCache ?? {},
  })
  const { narrative, source, model } = await generateNarrative(facts, notesForFocus)
  const overview: AiOverview = { facts, narrative, teamNotes: notesForFocus, source, model, generatedAt: new Date().toISOString() }
  await aiOverviewsRepo.set(projectId, docId, { overview, rawCache, inputsKey, dayKey: today })
  return overview
}
