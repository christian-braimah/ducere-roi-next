// A permanent cache of LinkedIn taxonomy URN -> display name
// ("urn:li:geo:90000049" -> "Los Angeles Metropolitan Area").
//
// Exists because of a hard quota, not for speed: Development Tier allows
// just 2 geo-BATCH_GET and 2 industries-BATCH_GET calls PER DAY for the
// whole app, while the Page alone has ~70 distinct metro areas. Looking
// names up on every sync would breach the quota on the first run and leave
// every later sync showing raw URNs.
//
// Safe to keep forever: these ids are stable taxonomy entries, so a name
// once resolved never needs fetching again. One doc per resource, holding
// a flat id -> name map.
import { getFirestore } from '../firebaseAdmin'

const COLLECTION = 'linkedinTaxonomy'

export type TaxonomyResource = 'geo' | 'industries'

export async function getNames(resource: TaxonomyResource): Promise<Record<string, string>> {
  const snap = await getFirestore().collection(COLLECTION).doc(resource).get()
  return snap.exists ? ((snap.data()?.names as Record<string, string>) ?? {}) : {}
}

// Merged, never replaced: a later sync that resolves a handful of new ids
// must not drop the ones already known.
export async function addNames(resource: TaxonomyResource, names: Record<string, string>): Promise<void> {
  if (Object.keys(names).length === 0) return
  await getFirestore().collection(COLLECTION).doc(resource).set({ names }, { merge: true })
}
