import { LoginForm } from '@/components/login-form'

export default function Login() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-6 bg-muted p-6 md:p-10">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex items-center gap-2 self-center font-medium">
          <div className="flex size-6 items-center justify-center rounded-md bg-primary text-xs font-semibold text-primary-foreground">
            D
          </div>
          Ducere · Marketing Performance
        </div>
        <LoginForm />
      </div>
    </div>
  )
}
