import { cn } from '@/lib/utils'

// Wordmark from ducerewealth.com. The dark lockup is for light surfaces;
// the light lockup is the same mark used in the site footer.
export function DucereLogo({ className }: { className?: string }) {
  return (
    <>
      <img src="/brand/ducere-logo.svg" alt="Ducere" className={cn('w-auto dark:hidden', className)} />
      <img
        src="/brand/ducere-logo-light.svg"
        alt=""
        aria-hidden
        className={cn('hidden w-auto dark:block', className)}
      />
    </>
  )
}
