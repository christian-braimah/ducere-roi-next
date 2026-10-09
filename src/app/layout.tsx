import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { Commissioner, Geist_Mono } from 'next/font/google'
import { Providers } from './providers'
import '@/styles.css'

const commissioner = Commissioner({ variable: '--font-commissioner', subsets: ['latin'] })
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] })

export const metadata: Metadata = {
  title: 'Ducere · Marketing Performance',
  description: 'Monthly marketing performance reporting for Ducere.',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${commissioner.variable} ${geistMono.variable}`} suppressHydrationWarning>
      {/* Browser extensions (e.g. ColorZilla's cz-shortcut-listen) add
          attributes to <body> before React hydrates; ignore those. Only
          this element's own attributes are exempt, not its children. */}
      <body suppressHydrationWarning>
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
