import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowRight, FileQuestion } from 'lucide-react'
import { DucereLogo } from '@/components/brand/DucereLogo'
import { IconTile } from '@/components/IconTile'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export const metadata: Metadata = {
  title: 'Page not found · Ducere',
}

// Any unknown URL: the app's font and theme, what happened, and a way back.
// The Overview link also works when signed out (it sends you to sign in).
export default function NotFound() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-8 bg-muted p-6 md:p-10">
      <DucereLogo className="h-8" lazy />
      <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-xl bg-card p-8 text-center ring-1 ring-foreground/10">
        <IconTile icon={FileQuestion} tone="brand" size="lg" />
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
          <p className="text-sm text-muted-foreground">
            This address doesn&apos;t match a page in Ducere Marketing Performance. It may have moved, or the link may
            be mistyped.
          </p>
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
          <Link href="/" className={cn(buttonVariants(), 'h-11 px-4 sm:h-10')}>
            Go to Overview
            <ArrowRight data-icon="inline-end" />
          </Link>
          <Link href="/login" className={cn(buttonVariants({ variant: 'outline' }), 'h-11 px-4 sm:h-10')}>
            Sign in
          </Link>
        </div>
      </div>
    </main>
  )
}
