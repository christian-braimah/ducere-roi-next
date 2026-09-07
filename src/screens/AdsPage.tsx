'use client'

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useAuth } from '../context/AuthContext'
import { useProject } from '../context/ProjectContext'
import { usePageHeader } from '../context/PageHeaderContext'
import StatCard from '../components/StatCard'
import { DateRangePicker, type DateRangeValue } from '../components/DateRangePicker'
import {
  connectGoogleAds,
  getAdvertisingInsights,
  getSyncStatus,
  type AdvertisingInsights,
  type DateRange,
  type SyncStatus,
} from '../services/metricsService'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Spinner } from '@/components/ui/spinner'
import { Skeleton } from '@/components/ui/skeleton'

type PageStatus = 'loading' | 'not-connected' | 'loaded' | 'error'

// Mirrors the real "loaded" layout below so the loading state reserves the
// same shape/space instead of jumping the page around — same rationale as
// WebsitePage's / SocialPage's skeletons.
function AdvertisingInsightsSkeleton() {
  return (
    <>
      <section className="mb-4 grid grid-cols-4 gap-3" aria-label="Loading advertising summary">
        {Array.from({ length: 4 }).map((_, index) => (
          <Card key={index} className="min-h-[108px] gap-1.5 rounded-[3px] px-3.5 py-3 shadow-none ring-0">
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="h-7 w-16" />
            <Skeleton className="mt-auto h-3 w-24" />
          </Card>
        ))}
      </section>

      <div className="mb-4 grid grid-cols-3 gap-3">
        {Array.from({ length: 3 }).map((_, index) => (
          <Card key={index} className="gap-3 rounded-[3px] px-5 py-4 shadow-none ring-0">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-3 w-24" />
          </Card>
        ))}
      </div>

      <Card className="mb-4 gap-3 rounded-[3px] px-5 py-4 shadow-none ring-0">
        <div>
          <Skeleton className="h-[17px] w-40" />
          <Skeleton className="mt-1.5 h-3 w-72" />
        </div>
        <div className="flex flex-col gap-3">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="flex items-center gap-4">
              <Skeleton className="h-4 flex-[3]" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-4 flex-1" />
            </div>
          ))}
        </div>
      </Card>
    </>
  )
}

function toDateInputValue(date: Date) {
  return date.toISOString().slice(0, 10)
}

function fromDateInputValue(value: string | undefined, fallback: Date): Date {
  if (!value) return fallback
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, (month ?? 1) - 1, day ?? 1)
}

function defaultDateRange(): DateRange {
  const to = new Date()
  const from = new Date()
  from.setDate(from.getDate() - 28)
  return { from: toDateInputValue(from), to: toDateInputValue(to) }
}

const numberFormatter = new Intl.NumberFormat('en-US')
const currencyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
})
const preciseCurrencyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 2,
})

function formatNumber(value: number) {
  return numberFormatter.format(value)
}

function formatCurrency(value: number) {
  return currencyFormatter.format(value)
}

function formatPreciseCurrency(value: number) {
  return preciseCurrencyFormatter.format(value)
}

function formatOrDash(value: number | null, formatter: (value: number) => string) {
  return value === null ? '—' : formatter(value)
}

function SyncStatusIndicator({ status }: { status: SyncStatus | null }) {
  if (!status || !status.connected) return null

  if (!status.lastSyncedAt) {
    return <Badge variant="neutral">Not synced yet</Badge>
  }

  const syncedAt = new Date(status.lastSyncedAt)
  const hoursAgo = (Date.now() - syncedAt.getTime()) / (1000 * 60 * 60)
  const isFresh = hoursAgo <= 24

  return (
    <Badge variant={isFresh ? 'accent' : 'caution'} title={`Google Ads data last synced ${syncedAt.toLocaleString()}`}>
      {isFresh ? 'Fresh' : 'Stale'} &middot; synced {syncedAt.toLocaleDateString()}
    </Badge>
  )
}

export default function AdsPage() {
  const { idToken } = useAuth()
  const { currentProject, loading: projectLoading, createProject } = useProject()

  const [status, setStatus] = useState<PageStatus>('loading')
  const [insights, setInsights] = useState<AdvertisingInsights | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null)

  const [dateRange, setDateRange] = useState<DateRange>(() => defaultDateRange())

  const [datasetId, setDatasetId] = useState('')
  const [connecting, setConnecting] = useState(false)
  const [connectError, setConnectError] = useState<string | null>(null)

  const [newProjectName, setNewProjectName] = useState('')
  const [creatingProject, setCreatingProject] = useState(false)

  const fetchInsights = useCallback(
    async (range: DateRange) => {
      if (!idToken || !currentProject) return
      setStatus('loading')
      setErrorMessage(null)

      try {
        const response = await getAdvertisingInsights(idToken, currentProject.id, range)
        setInsights(response.insights)
        setDateRange({ from: response.insights.range.from, to: response.insights.range.to })
        setStatus('loaded')
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to load advertising data'
        if (message.toLowerCase().includes('not connected')) {
          setStatus('not-connected')
        } else {
          setErrorMessage(message)
          setStatus('error')
        }
      }
    },
    [idToken, currentProject],
  )

  useEffect(() => {
    fetchInsights(defaultDateRange())
  }, [fetchInsights])

  function handleApplyRange() {
    fetchInsights(dateRange)
  }

  const dateRangePickerValue: DateRangeValue = useMemo(
    () => ({
      from: fromDateInputValue(dateRange.from, new Date()),
      to: fromDateInputValue(dateRange.to, new Date()),
    }),
    [dateRange.from, dateRange.to],
  )

  function handleRangeChange(next: DateRangeValue) {
    setDateRange({ from: toDateInputValue(next.from), to: toDateInputValue(next.to) })
  }

  useEffect(() => {
    if (!idToken) return
    getSyncStatus(idToken, 'google-ads')
      .then(setSyncStatus)
      .catch(() => setSyncStatus(null))
  }, [idToken, status])

  async function handleConnect(event: FormEvent) {
    event.preventDefault()
    if (!idToken || !datasetId.trim()) return
    setConnecting(true)
    setConnectError(null)
    try {
      await connectGoogleAds(idToken, datasetId.trim())
      await fetchInsights(dateRange)
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : 'Unable to connect Google Ads')
    } finally {
      setConnecting(false)
    }
  }

  async function handleCreateProject(event: FormEvent) {
    event.preventDefault()
    if (!newProjectName.trim()) return
    setCreatingProject(true)
    try {
      await createProject(newProjectName.trim())
      setNewProjectName('')
    } finally {
      setCreatingProject(false)
    }
  }

  const showDateRangeControls = Boolean(currentProject) && status !== 'not-connected'
  usePageHeader(
    'Advertising',
    showDateRangeControls ? (
      <>
        <DateRangePicker range={dateRangePickerValue} onRangeChange={handleRangeChange} />
        <Button
          type="button"
          onClick={handleApplyRange}
          disabled={status === 'loading'}
          className="h-9.5 rounded-[3px] bg-primary text-primary-foreground hover:bg-primary/90"
        >
          Apply
        </Button>
      </>
    ) : undefined,
  )

  if (projectLoading) {
    return (
      <main className="mx-auto w-full max-w-[1180px] px-4 py-6">
        <Spinner />
      </main>
    )
  }

  if (!currentProject) {
    return (
      <main className="mx-auto w-full max-w-[1180px] px-4 py-6">
        <header className="mb-5">
          <h1 className="text-2xl font-semibold text-foreground">Advertising</h1>
        </header>
        <Card className="gap-4 rounded-[3px] px-5 py-4 shadow-none ring-0">
          <div>
            <h2 className="text-[17px] font-semibold text-foreground">Create a project to get started</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Advertising insights are tracked per project. Create your first project below.
            </p>
          </div>
          <form className="flex flex-wrap items-end gap-3" onSubmit={handleCreateProject}>
            <div className="flex min-w-55 flex-1 flex-col gap-1.5">
              <Label htmlFor="project-name" className="text-[10px] tracking-wide text-muted-foreground uppercase">
                Project name
              </Label>
              <Input
                id="project-name"
                type="text"
                required
                value={newProjectName}
                onChange={(event) => setNewProjectName(event.target.value)}
                className="h-9.5 rounded-[3px]"
              />
            </div>
            <Button
              type="submit"
              disabled={creatingProject}
              className="h-9.5 rounded-[3px] bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {creatingProject ? 'Creating...' : 'Create project'}
            </Button>
          </form>
        </Card>
      </main>
    )
  }

  return (
    <main className="mx-auto w-full max-w-[1180px] px-4 py-6">
      <header className="mb-5">
        <h1 className="text-2xl font-semibold text-foreground">Advertising</h1>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Google Ads spend reconciled against HubSpot-verified qualified leads and GA4 sessions
          for the selected date range.
        </p>
      </header>

      {status === 'loading' ? <AdvertisingInsightsSkeleton /> : null}

      {status === 'error' ? (
        <Card className="rounded-[3px] px-5 py-4 shadow-none ring-0">
          <p className="text-xs text-destructive">{errorMessage}</p>
        </Card>
      ) : null}

      {status === 'not-connected' ? (
        <Card className="gap-4 rounded-[3px] px-5 py-4 shadow-none ring-0">
          <div>
            <h2 className="text-[17px] font-semibold text-foreground">Connect Google Ads</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              This requires BigQuery Data Transfer Service for Google Ads to already be set up in
              your Google Cloud project — this app queries the resulting BigQuery dataset rather
              than the Google Ads API directly. Enter that dataset&apos;s ID below.
            </p>
          </div>
          <form className="flex flex-wrap items-end gap-3" onSubmit={handleConnect}>
            <div className="flex min-w-55 flex-1 flex-col gap-1.5">
              <Label htmlFor="dataset-id" className="text-[10px] tracking-wide text-muted-foreground uppercase">
                BigQuery dataset ID
              </Label>
              <Input
                id="dataset-id"
                type="text"
                placeholder="e.g. google_ads_transfer"
                required
                value={datasetId}
                onChange={(event) => setDatasetId(event.target.value)}
                className="h-9.5 rounded-[3px]"
              />
            </div>
            <Button
              type="submit"
              disabled={connecting}
              className="h-9.5 rounded-[3px] bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {connecting ? 'Connecting...' : 'Connect'}
            </Button>
          </form>
          {connectError ? <p className="text-xs text-destructive">{connectError}</p> : null}
        </Card>
      ) : null}

      {status === 'loaded' && insights ? (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">Data note:</span>
            <span>
              Google Ads activity for {insights.range.from} to {insights.range.to}.
            </span>
            <SyncStatusIndicator status={syncStatus} />
          </div>

          {/* Advertising Insight */}
          <Card className="mb-4 gap-4 rounded-[3px] px-5 py-4 shadow-none ring-0">
            <div>
              <h2 className="text-[17px] font-semibold text-foreground">Advertising Insight</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                HubSpot CRM is the governing source for lead quality — Ads conversions alone can
                overcount.
              </p>
            </div>

            <section className="grid grid-cols-4 gap-3" aria-label="Advertising summary">
              <StatCard
                label="Cost / Qualified Lead"
                value={formatOrDash(insights.topStats.costPerQualifiedLead, formatCurrency)}
                tone="neutral"
              />
              <StatCard
                label="Qualified Leads"
                value={formatNumber(insights.topStats.qualifiedLeads)}
                tone="positive"
              />
              <StatCard
                label="Display Waste"
                value={formatCurrency(insights.topStats.displayWaste)}
                helper={insights.topStats.displayWaste > 0 ? 'spend with no qualified leads' : undefined}
                tone="warning"
              />
              <StatCard
                label="Governing Source"
                value="CRM"
                helper={insights.topStats.governingSource}
                tone="neutral"
              />
            </section>

            {insights.staleNotice ? (
              <div className="flex items-start gap-2">
                <Badge variant="caution">Partial</Badge>
                <p className="text-xs text-muted-foreground">{insights.staleNotice}</p>
              </div>
            ) : null}
          </Card>

          {/* Top Performing Campaigns */}
          <Card className="mb-4 gap-3 rounded-[3px] px-5 py-4 shadow-none ring-0">
            <div>
              <h2 className="text-[17px] font-semibold text-foreground">Top Performing Campaigns</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Ranked by qualified leads, then spend.
              </p>
            </div>
            {insights.topCampaigns.length > 0 ? (
              <div className="grid grid-cols-3 gap-3">
                {insights.topCampaigns.map((campaign) => (
                  <Card key={campaign.campaignId} className="gap-2 rounded-[3px] px-4 py-3 shadow-none ring-0">
                    <div className="flex items-center justify-between">
                      <Badge variant="outline">{campaign.channelType}</Badge>
                    </div>
                    <p className="text-[15px] font-semibold text-foreground">{campaign.campaignName}</p>
                    <div className="flex flex-col gap-1 text-xs text-muted-foreground">
                      <div className="flex justify-between">
                        <span>Spend</span>
                        <span className="font-medium text-foreground">{formatCurrency(campaign.cost)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Sessions</span>
                        <span className="font-medium text-foreground">
                          {campaign.sessions === null ? '—' : formatNumber(campaign.sessions)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Qualified leads</span>
                        <span className="font-medium text-foreground">{formatNumber(campaign.qualifiedLeads)}</span>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">No campaigns in this date range.</p>
            )}
          </Card>

          {/* Campaign Inventory */}
          <Card className="mb-4 gap-3 rounded-[3px] px-5 py-4 shadow-none ring-0">
            <div>
              <h2 className="text-[17px] font-semibold text-foreground">Campaign Inventory</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Every campaign active in the current period.
              </p>
            </div>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">Campaign</TableHead>
                  <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">Channel</TableHead>
                  <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">Spend</TableHead>
                  <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">Impressions</TableHead>
                  <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">Clicks</TableHead>
                  <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">Sessions</TableHead>
                  <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">New Contacts</TableHead>
                  <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">Qual. Leads</TableHead>
                  <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">Cost / Lead</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {insights.campaignInventory.rows.map((row) => (
                  <TableRow key={row.campaignId} className="hover:bg-transparent">
                    <TableCell className="font-medium text-foreground">{row.campaignName}</TableCell>
                    <TableCell>{row.channelType}</TableCell>
                    <TableCell>{formatCurrency(row.cost)}</TableCell>
                    <TableCell>{formatNumber(row.impressions)}</TableCell>
                    <TableCell>{formatNumber(row.clicks)}</TableCell>
                    <TableCell>{row.sessions === null ? '—' : formatNumber(row.sessions)}</TableCell>
                    <TableCell>{formatNumber(row.newContacts)}</TableCell>
                    <TableCell>{formatNumber(row.qualifiedLeads)}</TableCell>
                    <TableCell>{formatOrDash(row.costPerLead, formatCurrency)}</TableCell>
                  </TableRow>
                ))}
                <TableRow className="hover:bg-transparent">
                  <TableCell className="font-semibold text-foreground">Total</TableCell>
                  <TableCell />
                  <TableCell className="font-semibold text-foreground">
                    {formatCurrency(insights.campaignInventory.total.cost)}
                  </TableCell>
                  <TableCell className="font-semibold text-foreground">
                    {formatNumber(insights.campaignInventory.total.impressions)}
                  </TableCell>
                  <TableCell className="font-semibold text-foreground">
                    {formatNumber(insights.campaignInventory.total.clicks)}
                  </TableCell>
                  <TableCell className="font-semibold text-foreground">
                    {insights.campaignInventory.total.sessions === null
                      ? '—'
                      : formatNumber(insights.campaignInventory.total.sessions)}
                  </TableCell>
                  <TableCell className="font-semibold text-foreground">
                    {formatNumber(insights.campaignInventory.total.newContacts)}
                  </TableCell>
                  <TableCell className="font-semibold text-foreground">
                    {formatNumber(insights.campaignInventory.total.qualifiedLeads)}
                  </TableCell>
                  <TableCell className="font-semibold text-foreground">
                    {formatOrDash(insights.campaignInventory.total.costPerLead, formatCurrency)}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </Card>

          {/* Conversion Reconciliation */}
          <Card className="mb-4 gap-3 rounded-[3px] px-5 py-4 shadow-none ring-0">
            <div>
              <h2 className="text-[17px] font-semibold text-foreground">Conversion Reconciliation</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Google Ads&apos; self-reported conversions vs. HubSpot-verified qualified leads.
              </p>
            </div>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">Campaign</TableHead>
                  <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">Ads Conversions</TableHead>
                  <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">CRM Qual. Leads</TableHead>
                  <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">Variance</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {insights.conversionReconciliation.rows.map((row) => (
                  <TableRow key={row.campaignId} className="hover:bg-transparent">
                    <TableCell className="font-medium text-foreground">{row.campaignName}</TableCell>
                    <TableCell>{formatNumber(row.adsConversions)}</TableCell>
                    <TableCell>{formatNumber(row.crmQualifiedLeads)}</TableCell>
                    <TableCell>{row.variance > 0 ? `+${row.variance}` : row.variance}</TableCell>
                  </TableRow>
                ))}
                <TableRow className="hover:bg-transparent">
                  <TableCell className="font-semibold text-foreground">Total</TableCell>
                  <TableCell className="font-semibold text-foreground">
                    {formatNumber(insights.conversionReconciliation.total.adsConversions)}
                  </TableCell>
                  <TableCell className="font-semibold text-foreground">
                    {formatNumber(insights.conversionReconciliation.total.crmQualifiedLeads)}
                  </TableCell>
                  <TableCell className="font-semibold text-foreground">
                    {insights.conversionReconciliation.total.variance > 0
                      ? `+${insights.conversionReconciliation.total.variance}`
                      : insights.conversionReconciliation.total.variance}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>

            {insights.topStats.displayWaste > 0 ? (
              <Card className="gap-1.5 rounded-[3px] border border-caution/30 bg-surface-caution px-4 py-3 shadow-none ring-0">
                <p className="text-[13px] font-semibold text-foreground">Display waste detected</p>
                <p className="text-xs text-muted-foreground">
                  {formatCurrency(insights.topStats.displayWaste)} spent on Display-network campaigns
                  produced zero qualified leads this period.
                </p>
              </Card>
            ) : null}
          </Card>

          {/* Search Terms */}
          <Card className="gap-3 rounded-[3px] px-5 py-4 shadow-none ring-0">
            <div>
              <h2 className="text-[17px] font-semibold text-foreground">Search Terms</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Top search terms by spend. Sessions and qualified leads aren&apos;t attributable at
                the term level — only spend/clicks are shown here.
              </p>
            </div>
            {insights.searchTerms.length > 0 ? (
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">Search Term</TableHead>
                    <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">Spend</TableHead>
                    <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">Clicks</TableHead>
                    <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">Cost / Click</TableHead>
                    <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">Negative Candidate</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {insights.searchTerms.map((term) => (
                    <TableRow key={term.searchTerm} className="hover:bg-transparent">
                      <TableCell className="font-medium text-foreground">{term.searchTerm}</TableCell>
                      <TableCell>{formatCurrency(term.spend)}</TableCell>
                      <TableCell>{formatNumber(term.clicks)}</TableCell>
                      <TableCell>{formatOrDash(term.costPerClick, formatPreciseCurrency)}</TableCell>
                      <TableCell>
                        {term.negativeCandidate ? <Badge variant="caution">Review</Badge> : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <p className="text-xs text-muted-foreground">
                No search-term data available (this account may not have search campaigns).
              </p>
            )}

            <Card className="gap-1.5 rounded-[3px] border border-border bg-muted px-4 py-3 shadow-none ring-0">
              <p className="text-[13px] font-semibold text-foreground">About &quot;Negative Candidate&quot;</p>
              <p className="text-xs text-muted-foreground">
                Flagged terms had meaningful spend/clicks with zero Ads-reported conversions — a
                signal worth reviewing, not a verdict. Confirm before adding as a negative keyword.
              </p>
            </Card>
          </Card>
        </>
      ) : null}
    </main>
  )
}
