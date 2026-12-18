import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { Link, Outlet, useParams } from 'react-router-dom'
import { Button, ErrorBox, Skelett } from '../components/ui'
import { AppHeader, Page } from '../components/AppShell'
import { useT } from '../lib/i18n'
import { getProject, listMembers, listTags } from '../lib/api'
import { useAuth } from '../lib/auth'
import type { MemberRole, Project, ProjectMember, Tag } from '../lib/types'
import { useAppShell } from './AppLayout'

interface ProjectCtxValue {
  project: Project
  setProject: (p: Project) => void
  tags: Tag[]
  rooms: Tag[]
  people: Tag[]
  tagById: (id: string | null | undefined) => Tag | undefined
  members: ProjectMember[]
  role: MemberRole
  canEdit: boolean
  isOwner: boolean
  reloadTags: () => Promise<void>
  reloadMembers: () => Promise<void>
  /** Chat gibt es nicht mehr (E104). Bleibt nur, damit die alte Chat-Seite uebersetzbar bleibt. */
  unread: number
  clearUnread: () => void
}

const Ctx = createContext<ProjectCtxValue | null>(null)

export function useProject(): ProjectCtxValue {
  const v = useContext(Ctx)
  if (!v) throw new Error('useProject ausserhalb von ProjectLayout')
  return v
}

/** Wie useProject, aber null ausserhalb eines Lagers (Kopfzeile, E78). */
export function useProjektOptional(): ProjectCtxValue | null {
  return useContext(Ctx)
}

export default function ProjectLayout() {
  const { pid = '' } = useParams()
  const { user } = useAuth()
  const t = useT()
  const shell = useAppShell()
  const { rememberProject: remember, forgetProject: forget } = shell

  const [project, setProject] = useState<Project | null>(null)
  const [tags, setTags] = useState<Tag[]>([])
  const [members, setMembers] = useState<ProjectMember[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const reloadTags = useCallback(async () => {
    setTags(await listTags(pid))
  }, [pid])

  const reloadMembers = useCallback(async () => {
    setMembers(await listMembers(pid))
  }, [pid])

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError(null)
    Promise.all([getProject(pid), listTags(pid), listMembers(pid)])
      .then(([p, t, m]) => {
        if (!alive) return
        setProject(p)
        setTags(t)
        setMembers(m)
        setLoading(false)
        // Damit die untere Leiste weiss, wohin Kisten und Verlauf fuehren.
        remember(p.id)
      })
      .catch((err: unknown) => {
        if (!alive) return
        setError(err instanceof Error ? err.message : String(err))
        setLoading(false)
        forget(pid)
      })
    return () => {
      alive = false
    }
  }, [pid, remember, forget])

  const me = members.find((m) => m.user_id === user?.id)

  const value = useMemo<ProjectCtxValue | null>(() => {
    if (!project) return null
    const role = me?.role ?? 'viewer'
    return {
      project,
      setProject,
      tags,
      rooms: tags.filter((t) => t.kind === 'room'),
      people: tags.filter((t) => t.kind === 'person'),
      tagById: (id) => (id ? tags.find((t) => t.id === id) : undefined),
      members,
      role,
      canEdit: role === 'owner' || role === 'editor',
      isOwner: role === 'owner',
      reloadTags,
      reloadMembers,
      unread: 0,
      clearUnread: () => undefined,
    }
  }, [project, tags, members, me, reloadTags, reloadMembers])

  /* Laden und Fehler behalten den Kopf mit Zurueck zur Uebersicht. */
  if (loading)
    return (
      <>
        <AppHeader title={t('begriff.umzug')} subtitle={t('umzuege.umzug_laden')} back="/app" />
        <Page>
          <Skelett label={t('umzuege.umzug_laden')} anzahl={4} />
        </Page>
      </>
    )
  if (error || !value)
    return (
      <>
        <AppHeader title={t('begriff.umzug')} back="/app" />
        <Page>
          <div className="mx-auto max-w-lg">
            <ErrorBox error={error ?? t('zustand.unbekannter_fehler')} />
            <Link to="/app" className="mt-4 inline-block">
              <Button variant="outline">{t('umzuege.zur_uebersicht')}</Button>
            </Link>
          </div>
        </Page>
      </>
    )

  return (
    <Ctx.Provider value={value}>
      <Outlet />
    </Ctx.Provider>
  )
}
