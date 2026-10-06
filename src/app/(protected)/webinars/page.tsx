import { Suspense } from 'react'
import WebinarsPage from '@/screens/WebinarsPage'

// The page reads its date range from the URL (useUrlDateRange), which
// needs a Suspense boundary when the route is prerendered.
export default function Page() {
  return (
    <Suspense>
      <WebinarsPage />
    </Suspense>
  )
}
