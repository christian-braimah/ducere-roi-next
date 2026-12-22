import { cn } from '@/lib/utils'
import { DotField } from './DotField'

// The Overview page as designed in Figma, in light and dark, with the Grayjoy
// logo in its sidebar. They're taller than any window, so the sidebar always
// runs off the bottom. The sign-in page is public, so these must only ever show
// sample data and no one's email.
// Lazy, so the browser only downloads the one for the current theme.
const PREVIEW = 'absolute top-0 left-0 w-[72rem] max-w-none'

function DashboardPreview() {
  return (
    <div className="absolute inset-0 overflow-hidden rounded-tl-2xl border-t border-l border-white/20 bg-[#f5f7f9] shadow-2xl select-none dark:bg-[#090d16]">
      <img
        src="/brand/login-preview-light.webp"
        alt=""
        width={3200}
        height={5200}
        loading="lazy"
        className={cn(PREVIEW, 'dark:hidden')}
      />
      <img
        src="/brand/login-preview-dark.webp"
        alt=""
        width={3200}
        height={5200}
        loading="lazy"
        className={cn(PREVIEW, 'hidden dark:block')}
      />
    </div>
  )
}

// The brand half of the sign-in page, shown from the lg breakpoint up. All
// decoration, so it's hidden from screen readers.
export function LoginShowcase({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn('relative flex-col overflow-hidden bg-[#0e6f96] pt-[16svh] pl-10 xl:pl-14 dark:bg-[#0b4f6c]', className)}
    >
      <DotField />
      <div className="relative min-h-0 flex-1">
        <DashboardPreview />
      </div>
    </div>
  )
}
