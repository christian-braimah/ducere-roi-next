import { GrayjoyLogo } from '@/components/brand/GrayjoyLogo'
import { LoginForm } from '@/components/login-form'
import { LoginShowcase } from '@/components/login/LoginShowcase'

export default function Login() {
  return (
    <main className="grid min-h-svh bg-card lg:grid-cols-[minmax(0,17fr)_minmax(0,23fr)]">
      <div className="flex flex-col justify-center px-6 py-10 sm:px-10 lg:justify-start lg:pt-[10svh] xl:px-16">
        <div className="mx-auto flex w-full max-w-md flex-col gap-10 lg:gap-14">
          <GrayjoyLogo className="h-10 self-start" />
          <LoginForm />
        </div>
      </div>
      <LoginShowcase className="sticky top-0 hidden h-svh lg:flex" />
    </main>
  )
}
