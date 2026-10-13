import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectAccess } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import * as hubspotService from '@/lib/server/hubspot/hubspot.service'
import * as leadOutcomesRepo from '@/lib/server/firestore/leadOutcomes.repo'
import { monthRangeFromId, reportingToday } from '@/lib/monthRange'
import { ADD_LEAD_STATUSES, ADVISORS, INVESTABLE_ASSETS, LEAD_SOURCES, REFERRAL_SOURCES } from '@/lib/leadSources'

type Context = { params: Promise<{ projectId: string }> }

// GET /api/projects/:projectId/leads?month=YYYY-MM — the Leads page: every
// lead that arrived in the month (see isLead), prospects and clients added in
// the Ducere Portal that month (see getPortalLeads), and leads from earlier
// months since September 2026 still in progress (see getLeadsInProgress). Display only for now; outcomes are still set on the Overview.
export const GET = withApi<Context>(async (request: NextRequest, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  await requireProjectAccess(uid, projectId)

  const month = new URL(request.url).searchParams.get('month') ?? ''
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new AppError(400, 'month must look like 2026-09')
  if (!hubspotService.isConfigured()) throw new AppError(503, 'HubSpot is not connected')

  const range = monthRangeFromId(month)
  // Shared by both lists and started, not awaited, so the lead search runs
  // alongside the portal search it's built from.
  const warehouse = hubspotService.getWarehouseLookup()
  const [enquiries, portalLeads, earlier] = await Promise.all([
    hubspotService.getLeads(range, warehouse),
    hubspotService.getPortalLeads(range),
    hubspotService.getLeadsInProgress({ before: range.from }, warehouse),
  ])
  const leads = [...enquiries, ...portalLeads].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
  return NextResponse.json({ month, leads, earlier })
})

const newLeadSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter the lead\'s full name').max(200),
    email: z.string().trim().email('Enter a valid email').max(254).optional().or(z.literal('')),
    phone: z.string().trim().max(40).optional().or(z.literal('')),
    firstContactDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the first contact date'),
    source: z.enum(LEAD_SOURCES),
    referredBy: z.string().trim().max(200).optional().or(z.literal('')),
    investableAssets: z.enum(INVESTABLE_ASSETS).nullable(),
    advisor: z.enum(ADVISORS.map((a) => a.value) as [string, ...string[]]).nullable(),
    outcome: z.enum(ADD_LEAD_STATUSES),
    notes: z.string().trim().max(2000).optional().or(z.literal('')),
  })
  .refine((lead) => lead.email || lead.phone, { message: 'An email or a phone number is required', path: ['email'] })
  .refine((lead) => lead.firstContactDate <= reportingToday(), {
    message: 'The first contact date can\'t be in the future',
    path: ['firstContactDate'],
  })

// POST /api/projects/:projectId/leads — adds a lead who never used the
// website form (a referral, call, email or event). Creates the HubSpot
// contact, then records what HubSpot has no field for yet alongside the
// lead's outcome.
export const POST = withApi<Context>(async (request: NextRequest, { params }) => {
  const { uid, firebaseUser } = await requireAuth(request)
  const { projectId } = await params
  await requireProjectAccess(uid, projectId)
  if (!hubspotService.isConfigured()) throw new AppError(503, 'HubSpot is not connected')

  const parsed = newLeadSchema.safeParse(await request.json())
  if (!parsed.success) throw new AppError(400, parsed.error.issues[0]?.message ?? 'Invalid lead')
  const lead = parsed.data

  const [firstName, ...rest] = lead.name.split(/\s+/)
  const { id } = await hubspotService.createLeadContact({
    firstName,
    lastName: rest.join(' '),
    email: lead.email || null,
    phone: lead.phone || null,
    advisor: lead.advisor,
  })
  const addedBy = firebaseUser.email || uid
  await leadOutcomesRepo.setLeadDetails(
    id,
    {
      source: lead.source,
      referredBy: REFERRAL_SOURCES.includes(lead.source) ? lead.referredBy || null : null,
      investableAssets: lead.investableAssets,
      firstContactDate: lead.firstContactDate,
      notes: lead.notes || null,
      addedBy,
      addedAt: new Date().toISOString(),
    },
    lead.outcome,
  )
  return NextResponse.json({ id }, { status: 201 })
})
