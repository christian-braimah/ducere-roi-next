// Shared validation/serialization for the costs and returns subresources —
// both are "amount + currency + occurredAt" records that only differ in
// which Firestore subcollection they live in, so the zod schemas and
// serialization helpers are shared rather than duplicated per resource.
import { z } from 'zod'
import { toIsoString } from './dates'

export const isoDateString = z.string().refine((value) => !Number.isNaN(Date.parse(value)), {
  message: 'occurredAt must be a valid ISO date string',
})

// `source` is intentionally not part of these schemas: costs/returns created
// through the human-facing API are always 'manual'. Sync-created records
// ('linkedin' / 'hubspot') are written by a separate code path, not this
// route — even if a client sends a `source` field, zod strips it.
export const createMoneyRecordSchema = z.object({
  amount: z.number(),
  currency: z.string().min(1),
  occurredAt: isoDateString,
})

export const updateMoneyRecordSchema = z
  .object({
    amount: z.number().optional(),
    currency: z.string().min(1).optional(),
    occurredAt: isoDateString.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, { message: 'No fields to update' })

export function formatZodError(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join(', ')
}

// Converts a Firestore-shaped record (occurredAt as a Timestamp) into a
// JSON-safe response shape (occurredAt as an ISO string).
export function serializeMoneyRecord(record: { [key: string]: unknown }) {
  return { ...record, occurredAt: toIsoString(record.occurredAt) }
}
