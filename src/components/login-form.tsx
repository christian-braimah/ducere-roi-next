'use client'

import { useState, type ComponentProps, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/context/AuthContext'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'

// Google sign-in isn't implemented yet (no OAuth provider wired up in
// Firebase Auth for this project) — kept as a feature flag rather than a
// visible-but-non-functional button, per this codebase's standing rule of
// never showing a control that looks clickable but does nothing. Flip this
// to true once the provider is actually configured.
const GOOGLE_LOGIN_ENABLED = false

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
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      await signIn(email, password)
      router.replace('/')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className={cn('flex flex-col gap-6', className)} {...props}>
      <Card className="overflow-hidden rounded-[3px] p-0 shadow-none ring-0">
        <CardContent className="grid p-0 md:grid-cols-2">
          <form onSubmit={handleSubmit} className="p-6 md:p-8">
            <FieldGroup>
              <div className="flex flex-col items-center gap-2 text-center">
                <h1 className="text-2xl font-semibold text-foreground">Sign in</h1>
                <p className="text-balance text-muted-foreground">
                  Use your existing account to access Ducere Marketing Performance.
                </p>
              </div>

              <Field>
                <FieldLabel htmlFor="email">Email address</FieldLabel>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="h-10 rounded-[3px]"
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="password">Password</FieldLabel>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="h-10 rounded-[3px]"
                />
              </Field>

              <FieldError errors={error ? [{ message: error }] : undefined} />

              <Field>
                <Button
                  type="submit"
                  disabled={submitting}
                  className="h-10.5 rounded-[3px] bg-primary text-primary-foreground hover:bg-primary/90"
                >
                  {submitting ? 'Signing in...' : 'Sign in'}
                </Button>
              </Field>

              {GOOGLE_LOGIN_ENABLED ? (
                <>
                  <FieldSeparator className="*:data-[slot=field-separator-content]:bg-card">
                    Or continue with
                  </FieldSeparator>
                  <Field>
                    <Button variant="outline" type="button" className="rounded-[3px]">
                      <GoogleIcon className="size-4" />
                      Continue with Google
                    </Button>
                  </Field>
                </>
              ) : null}

              <FieldDescription className="text-center">
                Having trouble signing in? Contact your Grayjoy administrator.
              </FieldDescription>
            </FieldGroup>
          </form>

        
        </CardContent>
      </Card>

      <FieldDescription className="px-6 text-center">
        Marketing performance only. This dashboard contains no client investment or portfolio
        data.
      </FieldDescription>
    </div>
  )
}
