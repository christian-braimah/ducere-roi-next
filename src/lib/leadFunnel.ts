// The Overview's "From lead to client" and "What it cost" sections: a
// period's leads by source and status, and what Google Ads spent on them.
// Built by lib/server/leadFunnel.service.ts.
import type { PeriodKind } from './overviewPeriods'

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
  /** The clients column: see PeriodFunnel.clientsColumn. */
  clients: number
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

export type FunnelMonth = { month: string; leads: number; qualified: number; becameClient: number }

export type PeriodFunnel = {
  period: { kind: PeriodKind; key: string; label: string; from: string; to: string; inProgress: boolean }
  /** The period before (all of it, or its first days while this one runs); null when there's none to compare. */
  comparison: { label: string; from: string; to: string } | null
  current: FunnelCounts
  prior: FunnelCounts | null
  bySource: FunnelSourceRow[]
  /** What the table's clients column counts: last month's leads that became clients (a month), else this period's. */
  clientsColumn: { label: string; total: number }
  cost: { current: FunnelCost; prior: FunnelCost | null; googleAds: FunnelCounts; priorGoogleAds: FunnelCounts | null }
  /** Leads by the month they arrived (empty for a single month). */
  byMonth: FunnelMonth[]
  /** For a month: what's still open before it can be closed. */
  checklist: { awaiting: number; staleInProgress: number } | null
}
