import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { Providers } from './providers'
import '@/styles.css'

export const metadata: Metadata = {
  title: 'Ducere ROI',
  description: 'Marketing ROI dashboard for Ducere.',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
