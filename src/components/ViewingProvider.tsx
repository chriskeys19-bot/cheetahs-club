import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useAuth } from '../auth/useAuth.ts'
import { chooseViewingId, VIEWING_STORAGE_KEY } from '../lib/guardians.ts'
import { loadGuardianOverview, type GuardianOverview } from '../lib/guardianStore.ts'
import { ViewingContext } from './viewing-context.ts'

function readStored(): string | null {
  try {
    return localStorage.getItem(VIEWING_STORAGE_KEY)
  } catch {
    return null
  }
}

function writeStored(id: string | null, selfId: string | null) {
  try {
    if (!id || id === selfId) localStorage.setItem(VIEWING_STORAGE_KEY, 'self')
    else localStorage.setItem(VIEWING_STORAGE_KEY, id)
  } catch {
    // The header still works for this visit.
  }
}

export function ViewingProvider({ children }: { children: ReactNode }) {
  const { session, accountProfile, profileReady } = useAuth()
  const selfId = session?.user.id ?? null
  const [overview, setOverview] = useState<GuardianOverview | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  const [ready, setReady] = useState(false)
  const [subjectId, setSubjectIdState] = useState<string | null>(null)
  const [token, setToken] = useState(0)

  const reload = useCallback(() => setToken((value) => value + 1), [])

  useEffect(() => {
    if (!profileReady || !selfId || accountProfile?.access_status === 'pending') {
      setReady(profileReady)
      return
    }
    let cancelled = false
    loadGuardianOverview().then((result) => {
      if (cancelled) return
      setOverview(result.overview.ready ? result.overview : null)
      setUnavailable(result.unavailable || !result.overview.ready)
      const selfIsPlayer = result.overview.ready ? result.overview.isPlayer : accountProfile?.is_player !== false
      const wardIds = result.overview.wards.map((ward) => ward.id)
      setSubjectIdState(
        chooseViewingId({
          storedId: readStored(),
          selfId,
          selfIsPlayer,
          wardIds,
        }),
      )
      setReady(true)
    })
    return () => {
      cancelled = true
    }
  }, [profileReady, selfId, accountProfile?.access_status, accountProfile?.is_player, token])

  const setSubjectId = useCallback(
    (id: string) => {
      setSubjectIdState(id)
      writeStored(id, selfId)
    },
    [selfId],
  )

  const value = useMemo(() => {
    const selfIsPlayer = overview ? overview.isPlayer : accountProfile?.is_player !== false
    const ward = overview?.wards.find((item) => item.id === subjectId) ?? null
    const viewingChild = Boolean(ward && ward.id !== selfId)
    const subjectName = viewingChild ? ward?.fullName ?? null : accountProfile?.full_name ?? null
    const teamIds = viewingChild ? ward?.teamIds ?? [] : []
    return {
      ready,
      unavailable,
      subjectId: viewingChild ? ward?.id ?? null : selfId,
      subjectName,
      teamIds,
      viewingChild,
      selfIsPlayer,
      wards: overview?.wards ?? [],
      overview,
      setSubjectId,
      reload,
    }
  }, [accountProfile?.full_name, accountProfile?.is_player, overview, ready, reload, selfId, setSubjectId, subjectId, unavailable])

  return <ViewingContext.Provider value={value}>{children}</ViewingContext.Provider>
}
