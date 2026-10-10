'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { useAuth } from './AuthContext'
import { listProjects, type Project } from '../services/projectsService'

type ProjectContextValue = {
  /** The one shared workspace every signed-in user works in. */
  currentProject: Project | null
  projects: Project[]
  loading: boolean
  /** Why the workspace couldn't be loaded (e.g. not set up on the server), or null. */
  error: string | null
  /** Ask for the workspace again (the WorkspaceUnavailable card's Try again). */
  retry: () => void
}

const ProjectContext = createContext<ProjectContextValue | undefined>(undefined)

export function ProjectProvider({ children }: { children: ReactNode }) {
  const { user, idToken, loading: authLoading } = useAuth()
  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (!idToken) {
      setProjects([])
      setError(null)
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const fetched = await listProjects(idToken)
      setProjects(fetched)
    } catch (err) {
      setProjects([])
      setError(err instanceof Error ? err.message : 'The workspace couldn’t be loaded.')
    } finally {
      setLoading(false)
    }
  }, [idToken])

  useEffect(() => {
    if (authLoading) return
    if (!user) {
      setProjects([])
      setError(null)
      setLoading(false)
      return
    }
    // Signed in, token still on its way (see AuthContext): still loading, so
    // pages show their skeleton rather than "workspace unavailable". Nothing
    // from a previous user is kept.
    if (!idToken) {
      setProjects([])
      setError(null)
      setLoading(true)
      return
    }
    refresh()
  }, [authLoading, user, idToken, refresh])

  const retry = useCallback(() => {
    void refresh()
  }, [refresh])

  // The server returns the one shared workspace (DEFAULT_PROJECT_ID) as a
  // one-item list; nobody creates or picks a project.
  const currentProject = projects[0] ?? null

  return (
    <ProjectContext.Provider value={{ currentProject, projects, loading, error, retry }}>
      {children}
    </ProjectContext.Provider>
  )
}

export function useProject() {
  const context = useContext(ProjectContext)
  if (!context) {
    throw new Error('useProject must be used within a ProjectProvider')
  }
  return context
}
