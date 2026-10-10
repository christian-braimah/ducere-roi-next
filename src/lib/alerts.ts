// The Alerts page: what needs someone's attention, worked out from the
// app's own data each time (see lib/server/alerts.service.ts), so an alert
// clears itself once it's dealt with. Shared by the server and the browser.

export type AlertGroup = 'action' | 'data'

export type AlertKind =
  | 'leadsAwaitingReview'
  | 'leadsToUpdate'
  | 'monthReadyToClose'
  | 'monthOverdue'
  | 'costsMissing'
  | 'googleAdsIncomplete'
  | 'linkedinOutOfDate'
  | 'connectionFailing'

export type Alert = {
  id: string
  /** 'action': someone needs to do something (counted in the sidebar badge). 'data': a data source needs a look. */
  group: AlertGroup
  kind: AlertKind
  title: string
  detail: string
  /** The month it's about, e.g. "September 2026". */
  period: string | null
  action: { label: string; href: string }
}

export type Alerts = { alerts: Alert[]; actionCount: number }

export const ALERT_GROUPS: { group: AlertGroup; label: string; empty: string }[] = [
  { group: 'action', label: 'Needs action', empty: 'Nothing needs doing right now.' },
  { group: 'data', label: 'Data health', empty: 'Every data source looks fine.' },
]

/** A lead in progress with no status change for this long needs an update. */
export const STALE_AFTER_DAYS = 30
/** A month still open this long after it ended is overdue to close. */
export const CLOSE_OVERDUE_DAYS = 10
/** A LinkedIn export older than this is out of date. */
export const LINKEDIN_STALE_DAYS = 35
