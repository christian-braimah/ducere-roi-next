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
import {
  createProject as createProjectRequest,
  listProjects,
  type Project,
} from '../services/projectsService'

type ProjectContextValue = {
  currentProject: Project | null
  projects: Project[]
  loading: boolean
  createProject: (name: string) => Promise<void>
}

const ProjectContext = createContext<ProjectContextValue | undefined>(undefined)

export function ProjectProvider({ children }: { children: ReactNode }) {
  const { user, idToken, loading: authLoading } = useAuth()
  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    if (!idToken) {
      setProjects([])
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const fetched = await listProjects(idToken)
      setProjects(fetched)
    } finally {
      setLoading(false)
    }
  }, [idToken])

  useEffect(() => {
    if (authLoading) return
    if (!user) {
      setProjects([])
      setLoading(false)
      return
    }
    // Signed in, token still on its way (see AuthContext): still loading, so
    // pages show their skeleton rather than "Create a project". Nothing from
    // a previous user is kept.
    if (!idToken) {
      setProjects([])
      setLoading(true)
      return
    }
    refresh()
  }, [authLoading, user, idToken, refresh])

  async function createProject(name: string) {
    if (!idToken) return
    await createProjectRequest(idToken, name)
    await refresh()
  }

  // Under the current one-client-per-login data model, each authenticated
  // user normally owns exactly one meaningful project. Auto-selecting the
  // first project in the list is intentional here, not a stand-in for a
  // missing "project switcher" feature.
  const currentProject = projects[0] ?? null

  return (
    <ProjectContext.Provider value={{ currentProject, projects, loading, createProject }}>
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
