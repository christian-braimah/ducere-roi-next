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
    // onAuthStateChanged fires on sign-in and sign-out only, not when
    // Firebase rotates the hourly ID token, so `idToken` here is the token
    // from sign-in. It's used as the "signed in" signal (queries and effects
    // wait for it) and as a fallback; it's deliberately not updated hourly,
    // since many effects depend on it and would all refetch. Each API
    // request gets a current token itself (services/apiClient.ts).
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
