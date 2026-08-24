'use client'

import { usePageHeader } from '../context/PageHeaderContext'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

type Integration = {
  provider: 'HubSpot' | 'LinkedIn'
  status: 'Connected' | 'Needs setup'
  lastSync: string
}

const integrations: Integration[] = [
  {
    provider: 'HubSpot',
    status: 'Connected',
    lastSync: 'Today, 9:42 AM',
  },
  {
    provider: 'LinkedIn',
    status: 'Needs setup',
    lastSync: 'Not synced',
  },
]

function DashboardPage() {
  usePageHeader('Dashboard')

  return (
    <main className="mx-auto w-full max-w-[1180px] px-4 py-6">
      <div className="mb-5 flex items-center justify-end gap-6">
        <Button className="rounded-[3px] bg-primary text-primary-foreground hover:bg-primary/90">
          New project
        </Button>
      </div>
      <div className="grid gap-2">
            {integrations.map((integration) => (
              <article
                key={integration.provider}
                className="flex items-center justify-between gap-3.5 border-t border-border pt-3.5 first:border-t-0 first:pt-0"
              >
                <div>
                  <h3 className="text-[13px] font-semibold text-foreground">
                    {integration.provider}
                  </h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">{integration.lastSync}</p>
                </div>
                <Badge variant={integration.status === 'Connected' ? 'accent' : 'caution'}>
                  {integration.status}
                </Badge>
              </article>
            ))}
          </div>
    </main>
  )
}

export default DashboardPage
