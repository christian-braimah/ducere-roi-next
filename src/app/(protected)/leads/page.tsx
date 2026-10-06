import { Suspense } from 'react'
import LeadsPage from '@/screens/LeadsPage'

// The page reads its month from the URL (?month=YYYY-MM), which needs a
// Suspense boundary when the route is prerendered.
export default function Page() {
  return (
    <Suspense>
      <LeadsPage />
    </Suspense>
  )
}
