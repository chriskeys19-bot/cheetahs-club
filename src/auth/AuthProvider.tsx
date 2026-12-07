import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AuthContext, type AuthValue } from './auth-context.ts'
import {
  clearInviteToken,
  finishGoogleSignIn,
  isGoogleOnlyUser,
  readInviteToken,
  writeOauthNotice,
} from '../lib/googleAuth.ts'
import { canSwitchRole, readStoredViewRole, writeStoredViewRole } from '../lib/roleView.ts'
import { ensureSplitwiseMembership, resetSplitwiseEnsureOnSignOut } from '../lib/splitwiseMembership.ts'
import { clearRecoveryMarker, recoverySessionApplied, supabase } from '../lib/supabase.ts'
import { isClubRole, type AccessStatus, type ClubRole, type Profile } from '../lib/types.ts'
import type { Session, SupabaseClient } from '@supabase/supabase-js'

function parseAccess(value: unknown, present: boolean): AccessStatus | undefined {
  if (!present) return undefined
  if (value === 'active') return 'active'
  return 'pending'
}

function parseProfile(value: unknown): Profile | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  if (typeof row.id !== 'string' || !isClubRole(row.role)) return null
  if (row.full_name !== null && typeof row.full_name !== 'string') return null
  return {
    id: row.id,
    full_name: row.full_name,
    role: row.role,
    access_status: parseAccess(row.access_status, 'access_status' in row),
    is_player: typeof row.is_player === 'boolean' ? row.is_player : undefined,
    is_guardian: typeof row.is_guardian === 'boolean' ? row.is_guardian : undefined,
    is_supporter: typeof row.is_supporter === 'boolean' ? row.is_supporter : undefined,
    managed: row.managed === true ? true : row.managed === false ? false : undefined,
    player_code: typeof row.player_code === 'string' ? row.player_code : null,
  }
}

async function fetchProfile(
  client: SupabaseClient,
  userId: string,
): Promise<{ userId: string; profile: Profile | null; error: string | null }> {
  const wide = await client
    .from('profiles')
    .select('id, full_name, role, access_status, is_player, is_guardian, is_supporter, managed, player_code')
    .eq('id', userId)
    .maybeSingle()
  const first =
    wide.error && /is_supporter/i.test(wide.error.message)
      ? await client
          .from('profiles')
          .select('id, full_name, role, access_status, is_player, is_guardian, managed, player_code')
          .eq('id', userId)
          .maybeSingle()
      : wide
  if (first.error && /is_player|is_guardian|player_code|managed/i.test(first.error.message)) {
    const legacy = await client.from('profiles').select('id, full_name, role, access_status').eq('id', userId).maybeSingle()
    if (legacy.error && /access_status/i.test(legacy.error.message)) {
      const second = await client.from('profiles').select('id, full_name, role').eq('id', userId).maybeSingle()
      if (second.error) return { userId, profile: null, error: second.error.message }
      return { userId, profile: parseProfile(second.data), error: null }
    }
    if (legacy.error) return { userId, profile: null, error: legacy.error.message }
    return { userId, profile: parseProfile(legacy.data), error: null }
  }
  if (first.error && /access_status/i.test(first.error.message)) {
    const second = await client.from('profiles').select('id, full_name, role').eq('id', userId).maybeSingle()
    if (second.error) return { userId, profile: null, error: second.error.message }
    return { userId, profile: parseProfile(second.data), error: null }
  }
  if (first.error) return { userId, profile: null, error: first.error.message }
  return { userId, profile: parseProfile(first.data), error: null }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const client = supabase
  const [session, setSession] = useState<Session | null>(null)
  const [authReady, setAuthReady] = useState(!client)
  const [profileState, setProfileState] = useState<{
    userId: string
    profile: Profile | null
    error: string | null
  } | null>(null)
  const [viewChoice, setViewChoice] = useState<ClubRole | null>(() => readStoredViewRole())
  const [recoveryEvent, setRecoveryEvent] = useState(false)
  const [gate, setGate] = useState<{ userId: string; ready: boolean } | null>(null)
  const profileTicket = useRef(0)

  useEffect(() => {
    if (!client) return

    let cancelled = false

    const { data: subscription } = client.auth.onAuthStateChange((event, next) => {
      if (cancelled) return
      if (event === 'PASSWORD_RECOVERY') setRecoveryEvent(true)
      if (event === 'SIGNED_OUT') {
        setRecoveryEvent(false)
        clearRecoveryMarker()
      }
      setSession(next)
      setAuthReady(true)
      if (event === 'SIGNED_OUT') {
        resetSplitwiseEnsureOnSignOut()
        return
      }
      if (!next) return
      // Password, invite sign-in, and Google OAuth all land here. Defer the
      // call so it does not run inside the auth callback, and never block login.
      if (event === 'SIGNED_IN') ensureSplitwiseMembership(true)
      else if (event === 'INITIAL_SESSION') ensureSplitwiseMembership(false)
    })

    client.auth.getSession().then(({ data }) => {
      if (cancelled) return
      setSession(data.session)
      setAuthReady(true)
    })

    return () => {
      cancelled = true
      subscription.subscription.unsubscribe()
    }
  }, [client])

  const userId = session?.user.id ?? null
  const onCallback = window.location.pathname === '/auth/callback'
  const needsGoogleGate = !!session && !onCallback && isGoogleOnlyUser(session.user)
  const googleGateReady = !needsGoogleGate || (gate?.userId === userId && gate.ready)

  useEffect(() => {
    if (!client || !userId) return
    const supabaseClient = client
    let cancelled = false

    async function checkGoogleMembership() {
      if (window.location.pathname === '/auth/callback') return
      const { data } = await supabaseClient.auth.getSession()
      const user = data.session?.user
      if (!user || user.id !== userId || !isGoogleOnlyUser(user)) return
      const result = await finishGoogleSignIn(readInviteToken())
      if (cancelled) return
      if (result.status === 'member' || result.status === 'joined' || result.status === 'pending') {
        clearInviteToken()
        const ticket = ++profileTicket.current
        const next = await fetchProfile(supabaseClient, userId)
        if (cancelled || ticket !== profileTicket.current) return
        setProfileState(next)
        setGate({ userId, ready: true })
        return
      }
      writeOauthNotice(result)
      clearInviteToken()
      await supabaseClient.auth.signOut()
    }

    void checkGoogleMembership()
    return () => {
      cancelled = true
    }
  }, [client, userId])

  useEffect(() => {
    if (!authReady || !client || !session) return

    const userId = session.user.id
    const ticket = ++profileTicket.current
    let cancelled = false

    fetchProfile(client, userId).then((next) => {
      if (!cancelled && ticket === profileTicket.current) setProfileState(next)
    })

    return () => {
      cancelled = true
    }
  }, [authReady, client, session])

  const accountProfile = session && profileState?.userId === session.user.id ? profileState.profile : null
  const profileError = session && profileState?.userId === session.user.id ? profileState.error : null
  const profileReady = !session ? authReady : profileState?.userId === session.user.id
  const allowed = canSwitchRole(session?.user.email)
  const viewRole =
    allowed && accountProfile && viewChoice && viewChoice !== accountProfile.role ? viewChoice : null
  // A missed PASSWORD_RECOVERY event still counts when this session's access
  // token is the one from the recovery redirect. The check is idempotent.
  const passwordRecovery = session !== null && (recoveryEvent || recoverySessionApplied(session.access_token))
  const profile = useMemo(() => {
    if (!accountProfile) return null
    if (!viewRole) return accountProfile
    return { ...accountProfile, role: viewRole }
  }, [accountProfile, viewRole])

  const signIn = useCallback(
    async (email: string, password: string) => {
      if (!client) return 'Supabase is not configured.'
      const { error } = await client.auth.signInWithPassword({
        email: email.trim(),
        password,
      })
      return error ? error.message : null
    },
    [client],
  )

  const acknowledgeRecovery = useCallback(() => {
    setRecoveryEvent(false)
    clearRecoveryMarker()
  }, [])

  const markGoogleReady = useCallback(() => {
    if (!userId) return
    setGate({ userId, ready: true })
  }, [userId])

  const reloadProfile = useCallback(async () => {
    if (!client || !userId) return
    const ticket = ++profileTicket.current
    const next = await fetchProfile(client, userId)
    if (ticket !== profileTicket.current) return
    setProfileState(next)
  }, [client, userId])

  const signOut = useCallback(async () => {
    if (!client) return
    const { error } = await client.auth.signOut()
    if (error) throw new Error(error.message)
  }, [client])

  const setViewRole = useCallback(
    (next: ClubRole | null) => {
      if (!allowed || !accountProfile) return
      const stored = next && next !== accountProfile.role ? next : null
      setViewChoice(stored)
      writeStoredViewRole(stored)
    },
    [allowed, accountProfile],
  )

  const value = useMemo<AuthValue>(
    () => ({
      session,
      profile,
      accountProfile,
      authReady,
      profileReady,
      profileError,
      canSwitchRole: allowed && accountProfile !== null,
      viewRole,
      setViewRole,
      passwordRecovery,
      acknowledgeRecovery,
      signIn,
      signOut,
      googleGateReady,
      markGoogleReady,
      reloadProfile,
    }),
    [
      session,
      profile,
      accountProfile,
      authReady,
      profileReady,
      profileError,
      allowed,
      viewRole,
      setViewRole,
      passwordRecovery,
      acknowledgeRecovery,
      signIn,
      signOut,
      googleGateReady,
      markGoogleReady,
      reloadProfile,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
