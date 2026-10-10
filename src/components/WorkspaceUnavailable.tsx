'use client'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useProject } from '@/context/ProjectContext'

// Shown in place of a page when the shared workspace couldn't be loaded:
// usually DEFAULT_PROJECT_ID isn't set (or names no project) on the server,
// which the server's message says. There's nothing for the user to create;
// they can only try again or tell whoever runs the deployment.
export default function WorkspaceUnavailable() {
  const { error, retry } = useProject()
  return (
    <main className="mx-auto w-full max-w-6xl p-4 md:p-6">
      <Card>
        <CardHeader>
          <CardTitle>The workspace isn’t available</CardTitle>
          <CardDescription>
            {error ?? 'Ducere’s workspace couldn’t be found. It’s set up on the server, so there’s nothing to create here.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button type="button" variant="outline" onClick={retry}>
            Try again
          </Button>
        </CardContent>
      </Card>
    </main>
  )
}
