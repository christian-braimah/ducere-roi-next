const BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? ''

type ApiErrorBody = {
  error?: {
    message?: string
  }
}

/**
 * Thin fetch wrapper for the Ducere ROI backend API.
 *
 * Every backend error response is shaped `{ error: { message: string } }`
 * with a non-2xx status code. This wrapper normalizes that into a thrown
 * JS `Error` carrying the backend's message, so callers can just
 * try/catch and show `err.message` directly.
 */
export async function apiFetch<T>(
  path: string,
  idToken: string,
  options: RequestInit = {},
): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
      ...options.headers,
    },
  })

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ApiErrorBody | null
    throw new Error(body?.error?.message || `Request failed: ${res.status}`)
  }

  if (res.status === 204) {
    return undefined as T
  }

  return res.json() as Promise<T>
}
