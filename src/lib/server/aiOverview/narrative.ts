// Turns `QuarterFacts` into the short narrative shown above the quarter
// comparison (or on the month tab) — via Gemini when GEMINI_API_KEY is set, otherwise (or when the
// model's output fails validation twice) via a plain template. Either way,
// every number in the narrative must come from the facts.
import { z } from 'zod'
import type { AiNarrative, MetricFacts, MetricKey, QuarterFacts } from '@/lib/aiOverview/types'
import { formatDate } from '@/lib/formatDate'
import { getEnv } from '../env'

// Metrics that may be listed as a high or low: the quarter comparison's
// rows. Derived ratios and the bot estimate are only for reasons and caveats.
const METRIC_KEYS = [
  'investment', 'mediaSpend', 'leads', 'qualifiedLeads', 'becameClient', 'costPerLead', 'mediaCostPerLead', 'websiteActiveUsers',
  'websiteNewUsers', 'contactFormSubmissions', 'linkedinNewFollowers', 'linkedinPageViews',
  'linkedinImpressions', 'linkedinPosts', 'linkedinImpressionsPerPost', 'linkedinEngagementRate', 'adsSpend', 'adsClicks',
  'adsClickThroughRate',
] as const satisfies readonly MetricKey[]

const narrativeSchema = z.object({
  headline: z.string().min(1).max(160),
  points: z
    .array(z.object({ metric: z.enum(METRIC_KEYS), direction: z.enum(['up', 'down', 'flat']), text: z.string().min(1).max(280) }))
    .min(1)
    .max(5),
  watch: z.string().max(280).nullable(),
})

// Gemini's structured-output schema (an OpenAPI subset) mirroring the zod
// schema above; zod is still the source of truth for what's accepted.
const responseSchema = {
  type: 'OBJECT',
  properties: {
    headline: { type: 'STRING' },
    points: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          metric: { type: 'STRING', enum: [...METRIC_KEYS] },
          direction: { type: 'STRING', enum: ['up', 'down', 'flat'] },
          text: { type: 'STRING' },
        },
        required: ['metric', 'direction', 'text'],
      },
    },
    watch: { type: 'STRING', nullable: true },
  },
  required: ['headline', 'points', 'watch'],
}

// The same rules for both overviews; only the period word changes.
function systemPrompt(period: 'quarter' | 'month'): string {
  return `You write a short ${period === 'month' ? 'monthly' : 'quarterly'} briefing for the executives of a financial-advisory firm about their marketing performance.

Rules:
- Use ONLY the figures in FACTS. Never calculate, estimate, round differently or introduce any number that is not in FACTS.
- When you mention a figure, copy its "display" string exactly (for example "$355" or "+21%").
- Changes are already computed in each metric's "change" and are measured against "focus.comparedToDetail". Describe them; do not recompute them.
- A metric's "change.good" says whether the change is good news (null means neither). Do not contradict it.
- If "focus.toDate" is true, the ${period} is still in progress: say "so far" and never imply the ${period} is finished.
- "websiteLikelyBotUsers" counts website users that look like crawlers or bots (data-centre towns such as Ashburn, Virginia, or traffic that never engages); "websiteBotShare" is their share of website users. They are already inside the website user figures, so describe user changes cautiously when the share is notable.
- A note like "Google Ads data from Sep-14-2026 only" or "No Google Ads data before …" means the Google Ads export doesn't cover the whole period: that figure is incomplete, not low. Never describe it as a fall or rise in spend; say ad figures are only partly available.
- Write any date exactly as it appears in FACTS (for example "Sep-30-2026"); never reformat it or spell out the month.
- If "focus.pending" is set, a newer ${period} has started but has too few days to compare yet; the card says so. Describe the focus ${period} only, and don't comment on the pending ${period}'s figures.
- Say "manually entered" for kind "manual" and "from the uploaded LinkedIn export" for kind "imported". Mention any "note" that affects how a figure should be read.
- Each point's "metric" and "direction" must match the metric you are describing and its "change.direction".
- Pick the 3 to 5 most decision-relevant changes. Lead with pipeline (qualified leads, cost per lead) when available.
- A point may add, in a few words, what explains the change, but only from TEAM NOTES (credit them: "per the team") or a derived ratio (metrics with "derived": true, e.g. contact forms per 1,000 visitors, cost per click). Never restate figures as an explanation, never cite a metric that moved the other way as the cause, and never invent causes. No explanation is better than a weak one.
- "websiteLikelyBotUsers" and "websiteBotShare" are never points; when the bot share is notable, put it in "watch".
- When qualified leads appear, use its "definition" so a reader knows what counts: briefly, in the text or reason.
- Use "watch" for the single most important caveat or risk (missing or partial data, a worrying decline), or null if there is none. It must add something the points don't already say; if it would only repeat them, use null.

Avoid repetition — the page already shows some of this:
- The card header already states the ${period} and what it is compared with. Never restate the comparison window ("compared to the first N days of …", "monthly entries compare month for month") in the headline or points.
- Each point is displayed next to a badge showing its change.display. Do not repeat that percentage in the point; describe the figures instead (the current value against the baseline display).
- "headline" is a one-sentence takeaway across the metrics, not a title. Do not start it with the ${period} name or words like "briefing" or "overview".
- No two points may say the same thing in different words.

- Plain, calm English for a busy executive. No hype, no jargon, no advice beyond what the figures show.

Reply with JSON only.`
}

// The subset of facts the model needs — only totals and pre-formatted
// figures; no lead names or contact details are ever included.
// Low-volume metrics are left out entirely: their changes are noise.
function promptFacts(facts: QuarterFacts) {
  return {
    // Dates go in already formatted the way the app shows them.
    asOf: formatDate(facts.asOf),
    focus: {
      ...facts.focus,
      pending: facts.focus.pending
        ? { label: facts.focus.pending.label, startsOn: formatDate(facts.focus.pending.startsOn) }
        : null,
    },
    // Named for what the columns are, so the model isn't told months are quarters.
    [periodOf(facts) === 'month' ? 'months' : 'quarters']: facts.quarters.map((q) => ({ label: q.label, status: q.status })),
    metrics: facts.metrics.filter((m) => !m.lowVolume).map((m) => ({
      metric: m.key,
      label: m.label,
      kind: m.kind,
      values: m.values.map((v) => ({ display: v.display, ...(v.note ? { note: v.note } : {}) })),
      baseline: m.baseline ? { display: m.baseline.display, ...(m.baseline.note ? { note: m.baseline.note } : {}) } : null,
      change: m.change ? { display: m.change.display, direction: m.change.direction, good: m.change.good } : null,
      ...(m.definition ? { definition: m.definition } : {}),
      ...(m.derived ? { derived: true } : {}),
    })),
    unavailable: facts.unavailable,
  }
}

// Every number that may legitimately appear in the narrative: the facts'
// display strings, plus quarter/year/day figures used in the date wording.
function allowedNumbers(facts: QuarterFacts, teamNotes: string | null): Set<number> {
  const allowed = new Set<number>([1, 2, 3, 4, facts.year, facts.year - 1])
  const add = (text: string) => extractNumbers(text).forEach((n) => allowed.add(n))
  add(facts.focus.label)
  add(facts.focus.comparedTo)
  add(facts.focus.comparedToDetail)
  add(formatDate(facts.asOf))
  if (facts.focus.pending) add(formatDate(facts.focus.pending.startsOn))
  if (teamNotes) add(teamNotes)
  for (const q of facts.quarters) add(q.label)
  for (const m of facts.metrics) {
    for (const v of m.values) add(`${v.display} ${v.note ?? ''}`)
    if (m.baseline) add(`${m.baseline.display} ${m.baseline.note ?? ''}`)
    if (m.change) add(m.change.display)
  }
  return allowed
}

// Dates must read like the rest of the app ("Sep-30-2026"), not 2026-09-30 or 9/30/2026.
const OTHER_DATE_FORMAT = /\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/

// The header shows "<focus> compared with <comparedTo>"; the narrative
// shouldn't spell that window out again. The headline may still name the
// quarters; points, which sit under the header, shouldn't.
function spellsOutWindow(text: string): boolean {
  return /\bdays? of\b|month for month/i.test(text)
}

function restatesComparison(text: string, facts: QuarterFacts): boolean {
  return text.includes(facts.focus.comparedTo) || spellsOutWindow(text)
}

function extractNumbers(text: string): number[] {
  return (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => Number(n.replace(/,/g, '')))
}

// Returns a reason string when the narrative fails a check, else null.
export function checkNarrative(narrative: AiNarrative, facts: QuarterFacts, teamNotes: string | null = null): string | null {
  const allowed = allowedNumbers(facts, teamNotes)
  const texts = [narrative.headline, narrative.watch ?? '', ...narrative.points.map((p) => p.text)]
  if (texts.some((text) => OTHER_DATE_FORMAT.test(text))) return 'writes a date in a format other than "Sep-30-2026"'
  for (const text of texts) {
    const stray = extractNumbers(text).find((n) => !allowed.has(n))
    if (stray !== undefined) return `uses a number not in the facts (${stray})`
  }
  if (spellsOutWindow(narrative.headline)) return 'restates the comparison window in the headline, which the card header already shows'
  const byKey = new Map(facts.metrics.map((m) => [m.key, m]))
  for (const point of narrative.points) {
    const metric = byKey.get(point.metric)
    if (!metric) return `mentions a metric that isn't in the facts (${point.metric})`
    if (metric.lowVolume) return `describes ${point.metric}, whose figures are too small to compare`
    const expected = metric.change?.direction ?? 'flat'
    if (point.direction !== expected) return `says ${point.metric} went ${point.direction}, but it went ${expected}`
    if (restatesComparison(point.text, facts)) return `restates the comparison window in the ${point.metric} point, which the card header already shows`
    const pct = metric.change?.display.endsWith('%') ? metric.change.display.replace(/^[+\-−]/, '') : null
    if (pct && point.text.includes(pct)) return `repeats the ${pct} change in the ${point.metric} point, which its badge already shows`
  }
  return null
}

async function callGemini(
  facts: QuarterFacts,
  teamNotes: string | null,
  apiKey: string,
  model: string,
  feedback?: string,
): Promise<unknown> {
  const notes = teamNotes?.trim() ? teamNotes.trim() : '(none)'
  const userText = `FACTS\n${JSON.stringify(promptFacts(facts))}\n\nTEAM NOTES for ${facts.focus.label}\n${notes}${
    feedback ? `\n\nYour previous answer was rejected because it ${feedback}. Follow the rules exactly.` : ''
  }`
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt(periodOf(facts)) }] },
        contents: [{ role: 'user', parts: [{ text: userText }] }],
        // Flash thinks before answering; a bounded budget keeps the reasoning
        // that explains changes without letting a reply run past the timeout.
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
          responseSchema,
          thinkingConfig: { thinkingBudget: 2048 },
        },
      }),
      signal: AbortSignal.timeout(60_000),
    },
  )
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    throw new Error(`Gemini request failed (${response.status}): ${body.slice(0, 300)}`)
  }
  const data = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] }
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? ''
  return JSON.parse(text)
}

function periodOf(facts: QuarterFacts): 'quarter' | 'month' {
  return facts.granularity === 'month' ? 'month' : 'quarter'
}

function directionWord(metric: MetricFacts): string {
  const change = metric.change
  if (!change || change.direction === 'flat') return 'held steady'
  const amount = change.display.replace(/^[+−]/, '')
  return change.direction === 'up' ? `rose ${amount}` : `fell ${amount}`
}

// Deterministic fallback: the biggest relative movers, in plain words.
export function templateNarrative(facts: QuarterFacts): AiNarrative {
  const soFar = facts.focus.toDate ? ' so far' : ''
  const focusIndex = facts.quarters.findIndex((q) => q.key === facts.focus.key)
  const byKey = new Map(facts.metrics.map((m) => [m.key, m]))
  const listable = new Set<string>(METRIC_KEYS)
  const movers = facts.metrics
    .filter((m) => listable.has(m.key) && m.change && !m.lowVolume)
    .sort((a, b) => Math.abs(b.change!.pct ?? 0) - Math.abs(a.change!.pct ?? 0))
    .slice(0, 4)

  const points = movers.map((m) => ({
    metric: m.key,
    direction: m.change!.direction,
    text: `${m.label}${soFar}: ${m.values[focusIndex].display}, against ${m.baseline?.display}.`,
  }))

  const leads = facts.metrics.find((m) => m.key === 'qualifiedLeads')
  const headline = leads?.change
    ? `Qualified leads ${directionWord(leads)}${soFar}.`
    : `The biggest changes this ${periodOf(facts)}.`

  const partial = facts.metrics.find((m) => !m.derived && m.values.some((v) => v.note && v.note !== 'Unavailable'))
  // A large bot share matters more than an incomplete figure: it changes how
  // every website number reads.
  const botShare = byKey.get('websiteBotShare')
  const botValue = botShare?.values[focusIndex]
  const watch =
    botShare && botValue?.value != null && botValue.value >= 20
      ? `About ${botValue.display} of website users look like bots or data-centre traffic, so website user figures overstate real visitors.`
      : (facts.unavailable[0] ?? (partial ? `Some figures are incomplete, including ${partial.label}.` : null))

  return {
    headline,
    points: points.length > 0 ? points : [{ metric: facts.metrics[0]?.key ?? 'qualifiedLeads', direction: 'flat', text: `There is not enough data yet to compare ${periodOf(facts)}s.` }],
    watch,
  }
}

export async function generateNarrative(
  facts: QuarterFacts,
  teamNotes: string | null = null,
): Promise<{ narrative: AiNarrative; source: 'gemini' | 'template'; model: string | null }> {
  const { geminiApiKey, geminiModel } = getEnv()
  if (!geminiApiKey || facts.metrics.every((m) => !m.change || m.lowVolume)) {
    return { narrative: templateNarrative(facts), source: 'template', model: null }
  }

  let feedback: string | undefined
  // Two tries at a valid answer, plus one retry after a pause when Gemini
  // is briefly overloaded (503) or rate-limited (429).
  let busyRetries = 1
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const parsed = narrativeSchema.safeParse(await callGemini(facts, teamNotes, geminiApiKey, geminiModel, feedback))
      if (!parsed.success) {
        feedback = 'did not match the required JSON shape'
        continue
      }
      const problem = checkNarrative(parsed.data, facts, teamNotes)
      if (!problem) return { narrative: parsed.data, source: 'gemini', model: geminiModel }
      feedback = problem
      console.warn(`AI overview: Gemini output rejected — ${problem}`)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (busyRetries > 0 && /\((503|429)\)/.test(message)) {
        busyRetries -= 1
        attempt -= 1
        await new Promise((resolve) => setTimeout(resolve, 4_000))
        continue
      }
      console.error('AI overview: Gemini call failed', err)
      break
    }
  }
  return { narrative: templateNarrative(facts), source: 'template', model: null }
}
