import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { useAuth } from '../auth/useAuth.ts'
import { onAccessChanged, pendingAccessCount } from '../lib/access.ts'
import { onDuesResponsesChanged, openClarificationCount } from '../lib/duesResponseStore.ts'
import { showsStaffTools } from '../lib/guardians.ts'
import { canManageClub, displayName, roleLabel } from '../lib/types.ts'
import { CopySignupLink } from './CopySignupLink.tsx'
import { Crest } from './Crest.tsx'
import { InstagramLink } from './InstagramLink.tsx'
import { ChildSwitcher } from './ChildSwitcher.tsx'
import { ClubScopeSwitcher } from './ClubScopeSwitcher.tsx'
import { RoleBadge } from './RoleBadge.tsx'
import { RoleSwitcher } from './RoleSwitcher.tsx'
import { StreamsProvider } from './StreamsProvider.tsx'
import { useViewing } from './viewing-context.ts'
import { ViewingProvider } from './ViewingProvider.tsx'

export function Shell() {
  return (
    <ViewingProvider>
      <ShellFrame />
    </ViewingProvider>
  )
}

function ShellFrame() {
  const { session, profile, accountProfile, viewRole, setViewRole, canSwitchRole, signOut } = useAuth()
  const viewing = useViewing()
  const navigate = useNavigate()
  const location = useLocation()
  const staff = showsStaffTools(profile?.role, accountProfile) && canManageClub(profile?.role)
  const isAdmin = profile?.role === 'admin'
  const [accessCount, setAccessCount] = useState(0)
  const [clarificationCount, setClarificationCount] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!staff) return
    let cancelled = false
    const load = () => {
      void pendingAccessCount().then((count) => {
        if (!cancelled) setAccessCount(count)
      })
    }
    load()
    const unsubscribe = onAccessChanged(() => {
      if (!cancelled) load()
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [staff, location.pathname])

  useEffect(() => {
    if (!isAdmin) return
    let cancelled = false
    const load = () => {
      void openClarificationCount().then((count) => {
        if (!cancelled) setClarificationCount(count)
      })
    }
    load()
    const unsubscribe = onDuesResponsesChanged(() => {
      if (!cancelled) load()
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [isAdmin, location.pathname])

  const email = session?.user.email ?? null
  const name = displayName(profile, email)
  const switchOptions = viewing.wards.length
    ? [
        ...(viewing.selfIsPlayer && session?.user.id
          ? [{ id: session.user.id, label: accountProfile?.full_name?.trim() || 'Myself' }]
          : []),
        ...viewing.wards.map((ward) => ({ id: ward.id, label: ward.fullName })),
      ]
    : []

  async function onSignOut() {
    setBusy(true)
    setError(null)
    try {
      await signOut()
      navigate('/login', { replace: true })
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Could not sign out.'
      setError(message)
      setBusy(false)
    }
  }

  return (
    <div className={canSwitchRole ? 'shell shell-preview' : 'shell'}>
      <header className="topbar">
        <div className="topbar-brand">
          <NavLink to="/" className="brand" end>
            <Crest width={56} alt="" />
            <span className="brand-text">
              <span className="brand-kicker">Cheetahs</span>
              <span className="brand-name">Cricket Club</span>
            </span>
          </NavLink>
          <InstagramLink />
        </div>
        <div className="topbar-user">
          <ChildSwitcher
            placement="header"
            subjectId={viewing.subjectId}
            options={switchOptions}
            onChange={viewing.setSubjectId}
          />
          {viewing.showClubSwitch ? (
            <ClubScopeSwitcher
              placement="header"
              clubWide={viewing.clubWide}
              mineLabel={viewing.selfIsPlayer ? 'My side' : "Player’s side"}
              onChange={viewing.setClubWide}
            />
          ) : null}
          <RoleSwitcher placement="header" />
          <div className="identity">
            <NavLink to="/profile" className="identity-name">
              {name}
            </NavLink>
            <span className="identity-email">{email}</span>
          </div>
          <RoleBadge role={profile?.role ?? null} label={viewing.supporter ? 'Club member' : undefined} />
          <button type="button" className="sign-out" onClick={onSignOut} disabled={busy}>
            {busy ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </header>
      <nav className="shell-nav" aria-label="Clubhouse">
        <RoleSwitcher placement="menu" />
        <ChildSwitcher
          placement="menu"
          subjectId={viewing.subjectId}
          options={switchOptions}
          onChange={viewing.setSubjectId}
        />
        {viewing.showClubSwitch ? (
          <ClubScopeSwitcher
            placement="menu"
            clubWide={viewing.clubWide}
            mineLabel={viewing.selfIsPlayer ? 'My side' : "Player’s side"}
            onChange={viewing.setClubWide}
          />
        ) : null}
        <div className="shell-nav-links">
          <NavLink to="/" end>
            Home
          </NavLink>
          <NavLink to="/announcements">Announcements</NavLink>
          <NavLink to="/activities">Activities</NavLink>
          <NavLink to="/schedules">Schedules</NavLink>
          <NavLink to="/streams">Streams</NavLink>
          <NavLink to="/polls">Polls</NavLink>
          {viewing.supporter ? null : (
          <NavLink
            to="/dues"
            aria-label={isAdmin && clarificationCount > 0 ? `Dues, ${clarificationCount} clarifications` : 'Dues'}
          >
            Dues
            {isAdmin && clarificationCount > 0 ? (
              <span className="nav-count">{clarificationCount > 99 ? '99+' : clarificationCount}</span>
            ) : null}
          </NavLink>
          )}
          <NavLink to="/feedback">Feedback</NavLink>
          {staff ? <NavLink to="/admin/members">Members</NavLink> : null}
          {staff ? <NavLink to="/invites">Invites</NavLink> : null}
          {staff ? (
            <NavLink to="/access" aria-label={accessCount > 0 ? `Access requests, ${accessCount} waiting` : 'Access requests'}>
              Access
              {accessCount > 0 ? <span className="nav-count">{accessCount > 99 ? '99+' : accessCount}</span> : null}
            </NavLink>
          ) : null}
          {staff ? <CopySignupLink /> : null}
          <NavLink to="/admin">Admin</NavLink>
        </div>
      </nav>
      {viewing.clubWide && viewing.showClubSwitch ? (
        <div className="view-banner" role="status">
          <p>
            <span className="view-banner-chip">Whole club</span>
            <span className="view-banner-note">Schedules and announcements include every side.</span>
          </p>
          <button type="button" className="view-banner-reset" onClick={() => viewing.setClubWide(false)}>
            {viewing.selfIsPlayer ? 'My side' : "Player’s side"}
          </button>
        </div>
      ) : null}
      {viewRole && accountProfile ? (
        <div className="view-banner" role="status">
          <p>
            <span className="view-banner-chip">Viewing as {roleLabel(viewRole)}</span>
            <span className="view-banner-note">UI only. Your saved role is unchanged.</span>
          </p>
          <button type="button" className="view-banner-reset" onClick={() => setViewRole(null)}>
            Reset
          </button>
        </div>
      ) : null}
      {error ? (
        <p className="shell-error" role="alert">
          {error}
        </p>
      ) : null}
      <StreamsProvider>
        <main className="shell-main">
          <Outlet />
        </main>
      </StreamsProvider>
    </div>
  )
}
