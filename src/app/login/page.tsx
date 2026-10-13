import RedirectIfSignedIn from '@/components/RedirectIfSignedIn'
import Login from '@/screens/Login'

export default function Page() {
  return (
    <RedirectIfSignedIn>
      <Login />
    </RedirectIfSignedIn>
  )
}
