// Shared (server + browser) shapes for the Overview page's AI overview.
// Kept free of any server-only imports so the client can import the types.
//
// The split that matters: `QuarterFacts` is computed deterministically in
// code (every number, delta and direction), and `AiNarrative` is the only
// part a language model writes. The UI renders the facts table straight
// from `QuarterFacts`, so the narrative can always be checked against it.

export type QuarterKey = `${number}-Q${1 | 2 | 3 | 4}`

export type QuarterStatus = 'complete' | 'inProgress' | 'notStarted'

export type MetricKey =
  | 'investment'
  | 'mediaSpend'
  | 'leads'
  | 'qualifiedLeads'
  | 'becameClient'
  | 'costPerLead'
  | 'mediaCostPerLead'
  | 'websiteActiveUsers'
  | 'websiteNewUsers'
  | 'websiteFormsPer1kVisitors'
  | 'websiteBotShare'
  | 'websiteLikelyBotUsers'
  | 'contactFormSubmissions'
  | 'linkedinNewFollowers'
  | 'linkedinPageViews'
  | 'linkedinImpressions'
  | 'linkedinPosts'
  | 'linkedinImpressionsPerPost'
  | 'linkedinEngagementRate'
  | 'adsSpend'
  | 'adsClicks'
  | 'adsClickThroughRate'
  | 'adsCostPerClick'

// 'percent' values are percentages (6.6 means 6.6%); their changes are in points.
// 'usdCents' is money shown to the cent ($9.56); 'ratio' a decimal to one place (2.2).
export type MetricUnit = 'count' | 'usd' | 'usdCents' | 'ratio' | 'percent'

// live = pulled from an integration (GA4/HubSpot/Google Ads);
// manual = typed in on the Overview page; imported = from an uploaded
// LinkedIn export; computed = derived here.
export type MetricKind = 'live' | 'manual' | 'imported' | 'computed'

// Whether "up" is good news. Spend is neutral — more or less of it isn't
// inherently good or bad on its own.
export type MetricPolarity = 'upIsGood' | 'downIsGood' | 'neutral'

export type Direction = 'up' | 'down' | 'flat'

export type MetricChange = {
  abs: number
  /** Null when the baseline is zero (a percentage would be meaningless). */
  pct: number | null
  direction: Direction
  /** Null for neutral-polarity metrics. */
  good: boolean | null
  /** Pre-formatted, e.g. "+21%" or "+3" when pct is null. */
  display: string
}

export type QuarterValue = {
  value: number | null
  display: string
  /** Set when the figure is known to be incomplete for this quarter. */
  note?: string
}

export type MetricFacts = {
  key: MetricKey
  label: string
  unit: MetricUnit
  kind: MetricKind
  polarity: MetricPolarity
  /** One entry per `QuarterFacts.quarters`, same order. */
  values: QuarterValue[]
  /** Change for the focus quarter against its comparison baseline. */
  change: MetricChange | null
  /** The baseline the focus-quarter change was measured against. */
  baseline: QuarterValue | null
  /** What the metric means, shown beside it, e.g. how a qualified lead is defined. */
  definition?: string
  /** Worked out from other metrics (a ratio) for the AI's explanations; not a table row. */
  derived?: boolean
  /**
   * Both sides are too small for the change to mean much (e.g. 0 against 2
   * leads). Still shown in the table; left out of the narrative.
   */
  lowVolume?: boolean
}

// A quarter ('2026-Q3') or, for the monthly overview, a month ('2026-09').
export type PeriodKey = QuarterKey | string

export type OverviewGranularity = 'quarter' | 'month'

export type QuarterInfo = {
  key: PeriodKey
  label: string
  from: string
  to: string
  status: QuarterStatus
}

// Despite the name, also the monthly overview's facts: `quarters` then holds
// the previous and focus months, and `granularity` is 'month'.
export type QuarterFacts = {
  /** Absent on overviews stored before monthly ones existed: those are quarterly. */
  granularity?: OverviewGranularity
  year: number
  asOf: string
  quarters: QuarterInfo[]
  /**
   * The quarter being compared: the one in progress once it has enough
   * days of data, otherwise the last complete one.
   */
  focus: {
    key: PeriodKey
    label: string
    toDate: boolean
    comparedTo: string
    comparedToDetail: string
    /** The quarter in progress, while it's too early to compare it. Absent on older stored overviews. */
    pending?: { label: string; startsOn: string } | null
  }
  metrics: MetricFacts[]
  /** Sources that couldn't be read, e.g. "Google Ads is not configured". */
  unavailable: string[]
}

export type AiNarrativePoint = {
  metric: MetricKey
  direction: Direction
  text: string
}

export type AiNarrative = {
  headline: string
  points: AiNarrativePoint[]
  watch: string | null
}

export type AiOverview = {
  facts: QuarterFacts
  narrative: AiNarrative
  /** The team's context notes for the focus quarter that the narrative was written with. */
  teamNotes?: string | null
  /** 'template' when no model is configured or the model's output failed checks. */
  source: 'gemini' | 'template'
  model: string | null
  generatedAt: string
}
