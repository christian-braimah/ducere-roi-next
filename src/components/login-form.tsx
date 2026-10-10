'use client'

import { useRef, useState, type ComponentProps, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { Eye, EyeOff } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { signInErrorMessage, validateSignIn, type SignInFieldErrors } from '@/lib/signInError'
import { cn } from '@/lib/utils'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'

// Google sign-in isn't implemented yet (no OAuth provider wired up in
// Firebase Auth for this project) — kept as a feature flag rather than a
// visible-but-non-functional button, per this codebase's standing rule of
// never showing a control that looks clickable but does nothing. Flip this
// to true once the provider is actually configured.
const GOOGLE_LOGIN_ENABLED = false

// Who resets passwords and adds accounts. There's no self-service reset in
// the app (accounts are created in Firebase by the agency), so the page says
// who to ask rather than offering a link that can't work.
const RESET_HELP =
  'Passwords can’t be reset from this page. Ask your contact at Grayjoy Digital, the agency that runs this dashboard for Ducere, to send you a reset link.'

// Phones zoom into any field under 16px when it's focused; the root font
// size here is fluid (about 15px on a phone), so the size is set in px.
const FIELD = 'h-[44px] text-[16px] md:text-sm'

function GoogleIcon(props: ComponentProps<'svg'>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" {...props}>
      <path
        d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z"
        fill="currentColor"
      />
    </svg>
  )
}

export function LoginForm({ className, ...props }: ComponentProps<'div'>) {
  const { signIn } = useAuth()
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<SignInFieldErrors>({})
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (submitting) return
    setError(null)
    const errors = validateSignIn(email, password)
    setFieldErrors(errors)
    if (errors.email) {
      emailRef.current?.focus()
      return
    }
    if (errors.password) {
      passwordRef.current?.focus()
      return
    }
    setSubmitting(true)
    try {
      await signIn(email.trim(), password)
      router.replace('/')
    } catch (err) {
      setError(signInErrorMessage(err))
      setSubmitting(false)
    }
  }

  return (
    <div className={cn('flex flex-col gap-6', className)} {...props}>
      <Card>
        <CardHeader className="text-center">
          <h1 data-slot="card-title" className="font-heading text-xl leading-snug font-semibold">
            Welcome back
          </h1>
          <CardDescription>Sign in to Ducere Marketing Performance</CardDescription>
        </CardHeader>
        <CardContent>
          {/* noValidate: errors are shown beside each field (and announced),
              not in the browser's own bubbles. */}
          <form onSubmit={handleSubmit} noValidate aria-busy={submitting}>
            <FieldGroup>
              {GOOGLE_LOGIN_ENABLED ? (
                <>
                  <Field>
                    <Button variant="outline" type="button" className="h-[44px]">
                      <GoogleIcon />
                      Continue with Google
                    </Button>
                  </Field>
                  <FieldSeparator className="*:data-[slot=field-separator-content]:bg-card">
                    Or continue with
                  </FieldSeparator>
                </>
              ) : null}
              {error ? (
                <Alert variant="destructive" role="alert" aria-live="assertive">
                  <AlertDescription className="text-destructive">{error}</AlertDescription>
                </Alert>
              ) : null}
              <Field data-invalid={fieldErrors.email ? true : undefined}>
                <FieldLabel htmlFor="email">Email</FieldLabel>
                <Input
                  ref={emailRef}
                  id="email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  className={FIELD}
                  value={email}
                  aria-invalid={fieldErrors.email ? true : undefined}
                  aria-describedby={fieldErrors.email ? 'email-error' : undefined}
                  onChange={(event) => {
                    setEmail(event.target.value)
                    if (fieldErrors.email) setFieldErrors((current) => ({ ...current, email: undefined }))
                  }}
                />
                {fieldErrors.email ? <FieldError id="email-error">{fieldErrors.email}</FieldError> : null}
              </Field>
              <Field data-invalid={fieldErrors.password ? true : undefined}>
                <div className="flex items-center justify-between gap-2">
                  <FieldLabel htmlFor="password">Password</FieldLabel>
                  <button
                    type="button"
                    className="-my-2 rounded-md px-1 py-2 text-sm text-primary underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                    aria-expanded={helpOpen}
                    aria-controls="sign-in-help"
                    onClick={() => setHelpOpen((open) => !open)}
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <Input
                    ref={passwordRef}
                    id="password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    className={cn(FIELD, 'pr-12')}
                    value={password}
                    aria-invalid={fieldErrors.password ? true : undefined}
                    aria-describedby={fieldErrors.password ? 'password-error' : undefined}
                    onChange={(event) => {
                      setPassword(event.target.value)
                      if (fieldErrors.password) setFieldErrors((current) => ({ ...current, password: undefined }))
                    }}
                  />
                  <button
                    type="button"
                    className="absolute inset-y-0 right-0 flex w-[44px] items-center justify-center rounded-r-lg text-muted-foreground hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    aria-controls="password"
                    onClick={() => setShowPassword((shown) => !shown)}
                  >
                    {showPassword ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
                  </button>
                </div>
                {fieldErrors.password ? <FieldError id="password-error">{fieldErrors.password}</FieldError> : null}
                {helpOpen ? (
                  <FieldDescription id="sign-in-help" className="rounded-lg bg-muted px-3 py-2 text-foreground">
                    {RESET_HELP}
                  </FieldDescription>
                ) : null}
              </Field>
              <Field>
                <Button type="submit" className="h-[44px] text-[16px] md:text-sm" disabled={submitting}>
                  {submitting ? <Spinner data-icon="inline-start" aria-hidden /> : null}
                  {submitting ? 'Signing in…' : 'Sign in'}
                </Button>
                <FieldDescription className="text-center">
                  Can&apos;t sign in or need an account? Grayjoy Digital, the agency that runs this dashboard for
                  Ducere, manages access.
                </FieldDescription>
              </Field>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
      <FieldDescription className="px-6 text-center">
        Marketing performance only. This dashboard contains no client investment or portfolio data.
      </FieldDescription>
    </div>
  )
}
