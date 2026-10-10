// The Overview's "From lead to client" and "What it cost" sections: a
// period's leads by source and status, and what Google Ads spent on them.
// Built by lib/server/leadFunnel.service.ts.
import type { PeriodKind } from './overviewPeriods'
import type { MonthLead } from '@/services/overviewService'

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

export type FunnelMonth = {
  /** 'YYYY-MM', or 'YYYY-Qn' when a long history is grouped by quarter. */
  month: string
  /** The bar's label, e.g. "Sep", "Sep '25" or "Q3 '25". */
  label: string
  leads: number
  qualified: number
  becameClient: number
  /** Still to come (a quarter in progress shows its later months empty). */
  upcoming: boolean
  /** Advisor review had begun, so qualified and clients are complete. */
  reviewed: boolean
}

export type PeriodFunnel = {
  period: { kind: PeriodKind; key: string; label: string; from: string; to: string; inProgress: boolean }
  /** The period before (all of it, or its first days while this one runs); null when there's none to compare. */
  comparison: { label: string; from: string; to: string } | null
  /** Whether both periods had advisor review throughout, so qualified and clients compare fairly. */
  reviewedComparison: boolean
  /** Whether the period had advisor review throughout (from September 2026). */
  reviewed: boolean
  current: FunnelCounts
  prior: FunnelCounts | null
  bySource: FunnelSourceRow[]
  /** What the table's clients column counts: last month's leads that became clients (a month), else this period's. */
  clientsColumn: { label: string; total: number }
  cost: { current: FunnelCost; prior: FunnelCost | null; googleAds: FunnelCounts; priorGoogleAds: FunnelCounts | null }
  /** Leads by the month they arrived: the period's months (empty for a month). */
  byMonth: FunnelMonth[]
  /** For a reviewed month: what's still open before it can be closed, with the leads behind each count. */
  checklist: {
    awaiting: number
    staleInProgress: number
    /** The month's leads still "Not yet marked". */
    awaitingLeads: MonthLead[]
    /** Leads up to the month's end still in progress, with no status change for STALE_AFTER_DAYS (lib/alerts.ts). */
    staleLeads: MonthLead[]
  } | null
}
