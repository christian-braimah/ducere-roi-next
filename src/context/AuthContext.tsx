'use client'

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth'
import { auth } from '../services/firebase'

type AuthContextValue = {
  user: User | null
  idToken: string | null
  loading: boolean
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [idToken, setIdToken] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const queryClient = useQueryClient()
  // Who the cached API data belongs to (see hooks/useApiQueries.ts).
  const cachedFor = useRef<string | null>(null)

  useEffect(() => {
    // We fetch/refresh the ID token once per auth-state change (login,
    // logout, or Firebase's own silent token refresh) rather than calling
    // `getIdToken()` before every API request. This keeps the token in
    // sync with `user` with a single code path; it's a slightly stale
    // token in the rare window right before Firebase rotates it, which is
    // an acceptable tradeoff for this app's scale.
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      // A different person (or nobody) mustn't see the last person's cached data.
      const uid = nextUser?.uid ?? null
      if (uid !== cachedFor.current) {
        queryClient.clear()
        cachedFor.current = uid
      }
      setUser(nextUser)
      if (nextUser) {
        const token = await nextUser.getIdToken()
        setIdToken(token)
      } else {
        setIdToken(null)
      }
      setLoading(false)
    })

    return unsubscribe
  }, [queryClient])

  async function signIn(email: string, password: string) {
    await signInWithEmailAndPassword(auth, email, password)
  }

  async function signOut() {
    await firebaseSignOut(auth)
  }

  return (
    <AuthContext.Provider value={{ user, idToken, loading, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
