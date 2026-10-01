'use client'

import { useState } from 'react'
import { ImageOff } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { getLinkPreview, type LinkPreview } from '@/services/linkPreviewService'
import { CursorPreviewCard } from '@/components/CursorPreviewCard'
import { Skeleton } from '@/components/ui/skeleton'

type PreviewState = { status: 'idle' | 'loading' } | { status: 'loaded'; preview: LinkPreview | null }

// "ducerewealth.com/about/team" — which page this is, since several pages
// share the same <title>.
function displayAddress(url: string): string {
  try {
    const parsed = new URL(url)
    const path = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/$/, '')
    return `${parsed.hostname.replace(/^www\./, '')}${path}`
  } catch {
    return url
  }
}

function PreviewBody({ state, title, url }: { state: PreviewState; title: string; url: string }) {
  const [imageFailed, setImageFailed] = useState(false)

  if (state.status !== 'loaded') {
    return (
      <div className="flex flex-col gap-3" aria-busy="true">
        <Skeleton className="aspect-[1.91/1] w-full rounded-md" />
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-2/3" />
      </div>
    )
  }

  const preview = state.preview
  const image = preview?.image && !imageFailed ? preview.image : null

  return (
    <div className="flex flex-col gap-3">
      {image ? (
        // A remote image from the site's own CDN; next/image would need every
        // possible host configured up front.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={image}
          alt=""
          className="aspect-[1.91/1] w-full rounded-md bg-muted object-cover"
          onError={() => setImageFailed(true)}
        />
      ) : (
        <div className="flex aspect-[1.91/1] w-full flex-col items-center justify-center gap-1.5 rounded-md bg-muted text-xs text-muted-foreground">
          <ImageOff className="size-4" />
          No SEO image
        </div>
      )}
      <div className="flex flex-col gap-1">
        <p className="leading-snug font-semibold text-pretty">{preview?.title ?? title}</p>
        {preview?.description ? (
          <p className="line-clamp-3 text-muted-foreground">{preview.description}</p>
        ) : (
          <p className="text-muted-foreground">
            {preview ? 'This page has no meta description.' : 'No preview available for this page.'}
          </p>
        )}
      </div>
      <p className="truncate text-xs text-muted-foreground">{displayAddress(url)}</p>
    </div>
  )
}

// A link to a page on the firm's website that shows the page's SEO image,
// title and description while hovered. The preview is fetched on first hover.
export function PagePreviewLink({ title, url, className }: { title: string; url: string; className?: string }) {
  const { idToken } = useAuth()
  const [state, setState] = useState<PreviewState>({ status: 'idle' })

  function handleOpenChange(open: boolean) {
    if (!open || state.status !== 'idle' || !idToken) return
    setState({ status: 'loading' })
    getLinkPreview(idToken, url)
      .then((preview) => setState({ status: 'loaded', preview }))
      .catch(() => setState({ status: 'loaded', preview: null }))
  }

  return (
    <CursorPreviewCard
      onOpenChange={handleOpenChange}
      trigger={
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className={className ?? 'text-foreground underline-offset-4 hover:underline'}
        />
      }
      content={<PreviewBody state={state} title={title} url={url} />}
    >
      {title}
    </CursorPreviewCard>
  )
}
