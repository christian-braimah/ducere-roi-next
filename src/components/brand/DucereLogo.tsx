import { cn } from '@/lib/utils'

// Wordmark from ducerewealth.com. The dark lockup is for light surfaces;
// the light lockup is the same mark used in the site footer.
// `lazy` keeps React from preloading both files: needed where the logo sits
// in the root not-found page, whose markup ships with every route.
export function DucereLogo({ className, lazy = false }: { className?: string; lazy?: boolean }) {
  const loading = lazy ? 'lazy' : undefined
  return (
    <>
      <img src="/brand/ducere-logo.svg" alt="Ducere" loading={loading} className={cn('w-auto dark:hidden', className)} />
      <img
        src="/brand/ducere-logo-light.svg"
        alt=""
        aria-hidden
        loading={loading}
        className={cn('hidden w-auto dark:block', className)}
      />
    </>
  )
}
