// The Overview's "From lead to client" and "What it cost" sections: one
// month's leads by source and status, and what Google Ads spent on them.
// Built by lib/server/leadFunnel.service.ts.

export const FUNNEL_SOURCES = ['Google Ads', 'Form', 'Zoom', 'Other'] as const
export type FunnelSource = (typeof FUNNEL_SOURCES)[number]

export type FunnelCounts = {
  leads: number
  /** Any status other than "Not yet marked". */
  reviewed: number
  /** Qualified, Became client, or a Ducere Portal Prospect or Client. */
  qualified: number
  notQualified: number
  awaiting: number
  becameClient: number
}

export type FunnelSourceRow = FunnelCounts & {
  source: FunnelSource
  /** Of last month's leads from this source, how many have since become clients. */
  clientsFromPreviousMonth: number
}

export type FunnelCost = {
  /** Google Ads spend in the period; null when there's no figure. */
  spend: number | null
  /** Why the figure may be incomplete, e.g. the export began mid-month. */
  note: string | null
  costPerLead: number | null
  costPerQualified: number | null
  costPerClient: number | null
}

export type MonthFunnel = {
  focus: { key: string; label: string; from: string; to: string; inProgress: boolean }
  /** The comparison window: all of last month, or its first days while the focus month runs. */
  previous: { key: string; label: string; from: string; to: string }
  current: FunnelCounts
  prior: FunnelCounts
  bySource: FunnelSourceRow[]
  clientsFromPreviousMonth: number
  cost: { current: FunnelCost; prior: FunnelCost; googleAds: FunnelCounts; priorGoogleAds: FunnelCounts }
}
