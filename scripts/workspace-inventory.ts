// Read-only inventory of the projects and GA4 connections in Firestore, to
// pick DEFAULT_PROJECT_ID and GA4_PROPERTY_ID for the single shared
// workspace. It only reads (gets, counts, lists); it never writes, moves or
// deletes anything, and has no option to.
//
// Run from the repo root with the same server credentials the app uses
// (.env.local: FIREBASE_PROJECT_ID plus FIREBASE_SERVICE_ACCOUNT_KEY or
// GOOGLE_APPLICATION_CREDENTIALS):
//
//   npm run inventory:workspace            # readable report
//   npm run inventory:workspace -- --json  # the same, as JSON
//
// Standalone on purpose (imports only firebase-admin, not the app's modules)
// so it runs under plain Node without the Next.js build.
import { existsSync } from 'node:fs'
import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore, type DocumentSnapshot } from 'firebase-admin/firestore'

const SUBCOLLECTIONS = [
  'periods',
  'costs',
  'returns',
  'sourceMappings',
  'aiOverviews',
  'overviewNotes',
  'linkedinImports',
  'emailImports',
] as const

type Counts = Record<(typeof SUBCOLLECTIONS)[number], number>

type ProjectReport = {
  id: string
  name: string | null
  ownerId: string | null
  ownerEmail: string | null
  createdAt: string | null
  updatedAt: string | null
  counts: Counts
  totalRecords: number
  months: { first: string | null; last: string | null; closed: number }
  otherSubcollections: string[]
}

type GaReport = {
  docId: string
  email: string | null
  connected: boolean
  propertyId: string | null
  connectedAt: string | null
}

function initApp() {
  const projectId = process.env.FIREBASE_PROJECT_ID
  if (!projectId) {
    throw new Error('FIREBASE_PROJECT_ID is not set. Run from the repo root with a filled-in .env.local.')
  }
  // Same rule as src/lib/server/googleCredentials.ts: a local key-file path
  // that doesn't exist is ignored rather than crashing credential discovery.
  const keyPath = process.env.GOOGLE_APPLICATION_CREDENTIALS
  if (keyPath && !existsSync(keyPath)) {
    console.warn(`GOOGLE_APPLICATION_CREDENTIALS points to a missing file (${keyPath}); ignoring it.`)
    delete process.env.GOOGLE_APPLICATION_CREDENTIALS
  }
  const rawKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY
  const credentials = rawKey
    ? (JSON.parse(Buffer.from(rawKey, 'base64').toString('utf8')) as Record<string, unknown>)
    : undefined
  return (
    getApps()[0] ??
    initializeApp({
      projectId,
      ...(credentials ? { credential: cert(credentials as unknown as ServiceAccount) } : {}),
    })
  )
}

function isoTime(value: unknown): string | null {
  if (!value) return null
  if (typeof value === 'string') return value
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof value.toDate === 'function') {
    return (value.toDate() as Date).toISOString()
  }
  return null
}

async function main() {
  const asJson = process.argv.includes('--json')
  const app = initApp()
  const db = getFirestore(app)
  const auth = getAuth(app)

  const emailCache = new Map<string, string | null>()
  async function emailOf(uid: string | null): Promise<string | null> {
    if (!uid) return null
    if (!emailCache.has(uid)) {
      const email = await auth
        .getUser(uid)
        .then((user) => user.email ?? null)
        .catch(() => null)
      emailCache.set(uid, email)
    }
    return emailCache.get(uid) ?? null
  }

  const projectSnaps = await db.collection('projects').get()
  const projects: ProjectReport[] = []
  for (const snap of projectSnaps.docs) {
    const data = snap.data()
    const ref = snap.ref
    const countEntries = await Promise.all(
      SUBCOLLECTIONS.map(async (name) => {
        const agg = await ref.collection(name).count().get()
        return [name, agg.data().count] as const
      }),
    )
    const counts = Object.fromEntries(countEntries) as Counts
    // Month ids (YYYY-MM) and status only, to show which months hold data.
    const periodSnaps = await ref.collection('periods').select('status').get()
    const monthIds = periodSnaps.docs.map((d) => d.id).filter((id) => /^\d{4}-\d{2}$/.test(id)).sort()
    const closed = periodSnaps.docs.filter((d) => d.get('status') === 'closed').length
    const known = new Set<string>(SUBCOLLECTIONS)
    const otherSubcollections = (await ref.listCollections()).map((c) => c.id).filter((id) => !known.has(id))
    const ownerId = typeof data.ownerId === 'string' ? data.ownerId : null
    projects.push({
      id: snap.id,
      name: typeof data.name === 'string' ? data.name : null,
      ownerId,
      ownerEmail: await emailOf(ownerId),
      createdAt: isoTime(data.createdAt) ?? isoTime((snap as DocumentSnapshot).createTime),
      updatedAt: isoTime((snap as DocumentSnapshot).updateTime),
      counts,
      totalRecords: Object.values(counts).reduce((sum, n) => sum + n, 0),
      months: { first: monthIds[0] ?? null, last: monthIds.at(-1) ?? null, closed },
      otherSubcollections,
    })
  }
  projects.sort((a, b) => b.totalRecords - a.totalRecords || (b.months.last ?? '').localeCompare(a.months.last ?? ''))

  const integrationSnaps = await db.collection('integrations').get()
  const ga: GaReport[] = []
  for (const snap of integrationSnaps.docs) {
    const entry = snap.get('googleAnalytics') as Record<string, unknown> | undefined
    if (!entry) continue
    ga.push({
      docId: snap.id,
      email: snap.id === 'workspace' ? null : await emailOf(snap.id),
      connected: Boolean(entry.connected),
      propertyId: entry.propertyId == null ? null : String(entry.propertyId),
      connectedAt: isoTime(entry.connectedAt),
    })
  }

  const gaIds = [...new Set(ga.filter((g) => g.connected && g.propertyId).map((g) => g.propertyId as string))]
  const suggestion = {
    DEFAULT_PROJECT_ID: projects[0]?.id ?? null,
    GA4_PROPERTY_ID:
      ga.find((g) => g.connected && g.propertyId && g.docId === projects[0]?.ownerId)?.propertyId ??
      (gaIds.length === 1 ? gaIds[0] : null),
  }

  if (asJson) {
    console.log(JSON.stringify({ firebaseProject: process.env.FIREBASE_PROJECT_ID, projects, googleAnalytics: ga, suggestion }, null, 2))
    return
  }

  console.log(`Firebase project: ${process.env.FIREBASE_PROJECT_ID}`)
  console.log(`\nProjects (${projects.length}), most data first:`)
  for (const p of projects) {
    console.log(`\n  ${p.id}  "${p.name ?? '(no name)'}"`)
    console.log(`    owner:    ${p.ownerEmail ?? '(unknown email)'} (${p.ownerId ?? 'no ownerId'})`)
    console.log(`    created:  ${p.createdAt ?? 'unknown'}   last changed: ${p.updatedAt ?? 'unknown'}`)
    console.log(
      `    months:   ${p.counts.periods} (${p.months.first ?? '-'} to ${p.months.last ?? '-'}, ${p.months.closed} closed)`,
    )
    console.log(
      '    records:  ' +
        SUBCOLLECTIONS.filter((n) => n !== 'periods')
          .map((n) => `${n} ${p.counts[n]}`)
          .join(', '),
    )
    if (p.otherSubcollections.length) console.log(`    other subcollections: ${p.otherSubcollections.join(', ')}`)
  }

  console.log(`\nGoogle Analytics connections (${ga.length}):`)
  if (!ga.length) console.log('  none stored')
  for (const g of ga) {
    console.log(
      `  integrations/${g.docId}  ${g.email ?? ''}  property ${g.propertyId ?? '-'}  ${g.connected ? 'connected' : 'not connected'}${g.connectedAt ? ` since ${g.connectedAt}` : ''}`,
    )
  }

  console.log('\nSuggestion (check it before using it):')
  console.log(`  DEFAULT_PROJECT_ID=${suggestion.DEFAULT_PROJECT_ID ?? '(pick one above)'}`)
  console.log(`  GA4_PROPERTY_ID=${suggestion.GA4_PROPERTY_ID ?? '(pick one above, or read it from GA4 Admin > Property settings)'}`)
  console.log('\nNothing was changed: this script only reads.')
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err)
  process.exitCode = 1
})
