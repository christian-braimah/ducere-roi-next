import { cn } from '@/lib/utils'

// Grayjoy Digital, the agency that runs the portal: the black mark for light
// surfaces, and the same mark inverted for dark ones.
export function GrayjoyLogo({ className }: { className?: string }) {
  return (
    <>
      <img src="/brand/grayjoy-logo.svg" alt="Grayjoy" className={cn('w-auto dark:hidden', className)} />
      <img src="/brand/grayjoy-logo-light.svg" alt="Grayjoy" className={cn('hidden w-auto dark:block', className)} />
    </>
  )
}
