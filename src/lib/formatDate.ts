import { format, isValid, parseISO } from 'date-fns'

// The app's one display format for dates: "Mar 17 2026". Months on their
// own read "Mar 2026", and timestamps add the time.

type DateInput = string | number | Date | null | undefined

// A date-only string ("2026-03-17") is read as that calendar day locally;
// `new Date()` would read it as UTC midnight, which is the evening before
// anywhere west of London.
function toDate(value: DateInput): Date | null {
  if (value == null || value === '') return null
  // Epoch milliseconds sometimes arrive as a string.
  if (typeof value === 'string' && /^\d{10,}$/.test(value)) value = Number(value)
  const date = typeof value === 'string' ? parseISO(value) : new Date(value)
  return isValid(date) ? date : null
}

export function formatDate(value: DateInput, fallback = '—'): string {
  const date = toDate(value)
  return date ? format(date, 'MMM dd yyyy') : fallback
}

export function formatDateTime(value: DateInput, fallback = '—'): string {
  const date = toDate(value)
  return date ? format(date, 'MMM dd yyyy, h:mm a') : fallback
}

/** "2026-05" → "May 2026". */
export function formatMonth(monthId: string): string {
  const date = toDate(/^\d{4}-\d{2}$/.test(monthId) ? `${monthId}-01` : monthId)
  return date ? format(date, 'MMM yyyy') : monthId
}
