import { Suspense } from 'react'
import DashboardPage from '@/screens/DashboardPage'

// The page reads its period from the URL (?view=&period=), which needs a
// Suspense boundary when the route is prerendered.
export default function Page() {
  return (
    <Suspense>
      <DashboardPage />
    </Suspense>
  )
}
