// Turns `QuarterFacts` into the short narrative shown above the quarter
// comparison — via Gemini when GEMINI_API_KEY is set, otherwise (or when the
// model's output fails validation twice) via a plain template. Either way,
// every number in the narrative must come from the facts.
import { z } from 'zod'
import type { AiNarrative, MetricFacts, MetricKey, QuarterFacts } from '@/lib/aiOverview/types'
import { getEnv } from '../env'

const METRIC_KEYS = [
  'investment', 'mediaSpend', 'qualifiedLeads', 'becameClient', 'costPerLead', 'mediaCostPerLead', 'websiteActiveUsers',
  'websiteNewUsers', 'contactFormSubmissions', 'socialContacts', 'linkedinNewFollowers', 'linkedinPageViews',
  'linkedinImpressions', 'adsSpend', 'adsClicks',
  'adsConversions',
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

const SYSTEM_PROMPT = `You write a short quarterly briefing for the executives of a financial-advisory firm about their marketing performance.

Rules:
- Use ONLY the figures in FACTS. Never calculate, estimate, round differently or introduce any number that is not in FACTS.
- When you mention a figure, copy its "display" string exactly (for example "$355" or "+21%").
- Changes are already computed in each metric's "change" and are measured against "focus.comparedToDetail". Describe them; do not recompute them.
- A metric's "change.good" says whether the change is good news (null means neither). Do not contradict it.
- If "focus.toDate" is true, the quarter is still in progress: say "so far" and never imply the quarter is finished.
- Say "manually entered" for kind "manual" and "from the uploaded LinkedIn export" for kind "imported". Mention any "note" that affects how a figure should be read.
- Each point's "metric" and "direction" must match the metric you are describing and its "change.direction".
- Pick the 3 to 5 most decision-relevant changes. Lead with pipeline (qualified leads, cost per lead) when available.
- Use "watch" for the single most important caveat or risk (missing or partial data, a worrying decline), or null if there is none.
- Plain, calm English for a busy executive. No hype, no jargon, no advice beyond what the figures show.

Reply with JSON only.`

// The subset of facts the model needs — only totals and pre-formatted
// figures; no lead names or contact details are ever included.
function promptFacts(facts: QuarterFacts) {
  return {
    asOf: facts.asOf,
    focus: facts.focus,
    quarters: facts.quarters.map((q) => ({ label: q.label, status: q.status })),
    metrics: facts.metrics.map((m) => ({
      metric: m.key,
      label: m.label,
      kind: m.kind,
      values: m.values.map((v) => ({ display: v.display, ...(v.note ? { note: v.note } : {}) })),
      baseline: m.baseline ? { display: m.baseline.display, ...(m.baseline.note ? { note: m.baseline.note } : {}) } : null,
      change: m.change ? { display: m.change.display, direction: m.change.direction, good: m.change.good } : null,
    })),
    unavailable: facts.unavailable,
  }
}

// Every number that may legitimately appear in the narrative: the facts'
// display strings, plus quarter/year/day figures used in the date wording.
function allowedNumbers(facts: QuarterFacts): Set<number> {
  const allowed = new Set<number>([1, 2, 3, 4, facts.year, facts.year - 1])
  const add = (text: string) => extractNumbers(text).forEach((n) => allowed.add(n))
  add(facts.focus.label)
  add(facts.focus.comparedTo)
  add(facts.focus.comparedToDetail)
  for (const q of facts.quarters) add(q.label)
  for (const m of facts.metrics) {
    for (const v of m.values) add(`${v.display} ${v.note ?? ''}`)
    if (m.baseline) add(`${m.baseline.display} ${m.baseline.note ?? ''}`)
    if (m.change) add(m.change.display)
  }
  return allowed
}

function extractNumbers(text: string): number[] {
  return (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => Number(n.replace(/,/g, '')))
}

// Returns a reason string when the narrative fails a check, else null.
export function checkNarrative(narrative: AiNarrative, facts: QuarterFacts): string | null {
  const allowed = allowedNumbers(facts)
  const texts = [narrative.headline, narrative.watch ?? '', ...narrative.points.map((p) => p.text)]
  for (const text of texts) {
    const stray = extractNumbers(text).find((n) => !allowed.has(n))
    if (stray !== undefined) return `uses a number not in the facts (${stray})`
  }
  const byKey = new Map(facts.metrics.map((m) => [m.key, m]))
  for (const point of narrative.points) {
    const metric = byKey.get(point.metric)
    if (!metric) return `mentions a metric that isn't in the facts (${point.metric})`
    const expected = metric.change?.direction ?? 'flat'
    if (point.direction !== expected) return `says ${point.metric} went ${point.direction}, but it went ${expected}`
  }
  return null
}

async function callGemini(facts: QuarterFacts, apiKey: string, model: string, feedback?: string): Promise<unknown> {
  const userText = `FACTS\n${JSON.stringify(promptFacts(facts))}${
    feedback ? `\n\nYour previous answer was rejected because it ${feedback}. Follow the rules exactly.` : ''
  }`
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts: [{ text: userText }] }],
        generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema },
      }),
      signal: AbortSignal.timeout(20_000),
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

function directionWord(metric: MetricFacts): string {
  const change = metric.change
  if (!change || change.direction === 'flat') return 'held steady'
  const amount = change.display.replace(/^[+−]/, '')
  return change.direction === 'up' ? `rose ${amount}` : `fell ${amount}`
}

// Deterministic fallback: the biggest relative movers, in plain words.
export function templateNarrative(facts: QuarterFacts): AiNarrative {
  const soFar = facts.focus.toDate ? ' so far' : ''
  const movers = facts.metrics
    .filter((m) => m.change)
    .sort((a, b) => Math.abs(b.change!.pct ?? 0) - Math.abs(a.change!.pct ?? 0))
    .slice(0, 4)

  const points = movers.map((m) => ({
    metric: m.key,
    direction: m.change!.direction,
    text: `${m.label} ${directionWord(m)}${soFar}, at ${m.values[facts.quarters.findIndex((q) => q.key === facts.focus.key)].display} against ${m.baseline?.display}.`,
  }))

  const leads = facts.metrics.find((m) => m.key === 'qualifiedLeads')
  const headline = leads?.change
    ? `${facts.focus.label}${soFar}: qualified leads ${directionWord(leads)} against ${facts.focus.comparedTo}.`
    : `${facts.focus.label}${soFar} compared with ${facts.focus.comparedTo}.`

  const partial = facts.metrics.find((m) => m.values.some((v) => v.note && v.note !== 'Unavailable'))
  const watch = facts.unavailable[0] ?? (partial ? `Some figures are incomplete, including ${partial.label}.` : null)

  return {
    headline,
    points: points.length > 0 ? points : [{ metric: facts.metrics[0]?.key ?? 'qualifiedLeads', direction: 'flat', text: 'There is not enough data yet to compare quarters.' }],
    watch,
  }
}

export async function generateNarrative(
  facts: QuarterFacts,
): Promise<{ narrative: AiNarrative; source: 'gemini' | 'template'; model: string | null }> {
  const { geminiApiKey, geminiModel } = getEnv()
  if (!geminiApiKey || facts.metrics.every((m) => !m.change)) {
    return { narrative: templateNarrative(facts), source: 'template', model: null }
  }

  let feedback: string | undefined
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const parsed = narrativeSchema.safeParse(await callGemini(facts, geminiApiKey, geminiModel, feedback))
      if (!parsed.success) {
        feedback = 'did not match the required JSON shape'
        continue
      }
      const problem = checkNarrative(parsed.data, facts)
      if (!problem) return { narrative: parsed.data, source: 'gemini', model: geminiModel }
      feedback = problem
      console.warn(`AI overview: Gemini output rejected — ${problem}`)
    } catch (err) {
      console.error('AI overview: Gemini call failed', err)
      break
    }
  }
  return { narrative: templateNarrative(facts), source: 'template', model: null }
}
