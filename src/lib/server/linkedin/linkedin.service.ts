// listResources, sync — calls into ./client.ts
// LinkedIn ad account/campaign listing and spend/engagement sync are out of
// scope for this pass; both are explicit stubs, same treatment as HubSpot's.

// STUB: real LinkedIn ad account/campaign listing is a further task.
export async function listResources() {
  return { todo: true, note: 'implement LinkedIn ad account/campaign listing' }
}

// STUB: real LinkedIn sync (ad spend/engagement/leads -> costs/returns) is a
// further task.
export async function sync() {
  return { synced: 0, source: 'linkedin' }
}
