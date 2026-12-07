import { useEffect, useLayoutEffect, useRef, useState } from 'react'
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
import { RoleBadge } from './RoleBadge.tsx'
import { RoleSwitcher } from './RoleSwitcher.tsx'
import { StreamsProvider } from './StreamsProvider.tsx'
import { useViewing } from './viewing-context.ts'
import { ViewingProvider } from './ViewingProvider.tsx'

type NavEdges = { left: boolean; right: boolean }

function readNavEdges(el: HTMLElement): NavEdges {
  const max = el.scrollWidth - el.clientWidth
  return {
    left: el.scrollLeft > 8,
    right: max - el.scrollLeft > 8,
  }
}

function scrollNavTabs(scroller: HTMLElement | null, direction: -1 | 1) {
  if (!scroller) return
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const amount = Math.max(120, Math.round(scroller.clientWidth * 0.72)) * direction
  scroller.scrollBy({ left: amount, behavior: reduced ? 'auto' : 'smooth' })
}

/** Center the active tab in the horizontal row without scrolling the page. */
function centerActiveTab(scroller: HTMLElement) {
  const active = scroller.querySelector<HTMLElement>('a.active')
  if (!active) return
  const scrollerBox = scroller.getBoundingClientRect()
  const activeBox = active.getBoundingClientRect()
  const delta = activeBox.left - scrollerBox.left - (scrollerBox.width - activeBox.width) / 2
  const max = Math.max(0, scroller.scrollWidth - scroller.clientWidth)
  const next = Math.min(Math.max(0, scroller.scrollLeft + delta), max)
  if (Math.abs(next - scroller.scrollLeft) < 2) return
  scroller.scrollTo({ left: next, behavior: 'auto' })
}

export function Shell() {
  return (
    <ViewingProvider>
      <ShellFrame />
    </ViewingProvider>
  )
}

function ShellFrame() {
  const { session, profile, accountProfile, viewRole, setViewRole, signOut } = useAuth()
  const viewing = useViewing()
  const navigate = useNavigate()
  const location = useLocation()
  const staff = showsStaffTools(profile?.role, accountProfile) && canManageClub(profile?.role)
  const isAdmin = profile?.role === 'admin'
  const [accessCount, setAccessCount] = useState(0)
  const [clarificationCount, setClarificationCount] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [navEdges, setNavEdges] = useState<NavEdges>({ left: false, right: false })
  const chromeRef = useRef<HTMLDivElement>(null)
  const linksRef = useRef<HTMLDivElement>(null)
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

  useLayoutEffect(() => {
    const chrome = chromeRef.current
    if (!chrome) return
    const query = window.matchMedia('(max-width: 767px)')
    const apply = () => {
      if (!query.matches) {
        document.documentElement.style.removeProperty('--shell-chrome-offset')
        return
      }
      const height = Math.ceil(chrome.getBoundingClientRect().height)
      document.documentElement.style.setProperty('--shell-chrome-offset', `${height + 12}px`)
    }
    apply()
    const observer = new ResizeObserver(apply)
    observer.observe(chrome)
    query.addEventListener('change', apply)
    return () => {
      observer.disconnect()
      query.removeEventListener('change', apply)
      document.documentElement.style.removeProperty('--shell-chrome-offset')
    }
  }, [])

  useLayoutEffect(() => {
    const el = linksRef.current
    if (!el) return
    if (window.matchMedia('(max-width: 767px)').matches) centerActiveTab(el)
    setNavEdges(readNavEdges(el))
  }, [location.pathname, staff, isAdmin, accessCount, clarificationCount])

  useEffect(() => {
    const el = linksRef.current
    if (!el) return
    const update = () => setNavEdges((prev) => {
      const next = readNavEdges(el)
      return prev.left === next.left && prev.right === next.right ? prev : next
    })
    update()
    el.addEventListener('scroll', update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(el)
    for (const child of el.children) observer.observe(child)
    return () => {
      el.removeEventListener('scroll', update)
      observer.disconnect()
    }
  }, [staff, isAdmin, accessCount, clarificationCount])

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
    <div className="shell">
      <div className="shell-chrome" ref={chromeRef}>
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
          <RoleSwitcher placement="header" />
          <div className="identity">
            <NavLink to="/profile" className="identity-name">
              {name}
            </NavLink>
            <span className="identity-email">{email}</span>
          </div>
          <RoleBadge role={profile?.role ?? null} />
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
        <div
          className={`shell-nav-scroll${navEdges.left ? ' is-overflow-left' : ''}${navEdges.right ? ' is-overflow-right' : ''}`}
        >
          <button
            type="button"
            className="shell-nav-cue shell-nav-cue-left"
            aria-label="Show earlier tabs"
            onClick={() => scrollNavTabs(linksRef.current, -1)}
          />
          <div className="shell-nav-links" ref={linksRef}>
          <NavLink to="/" end>
            Home
          </NavLink>
          <NavLink to="/announcements">Announcements</NavLink>
          <NavLink to="/activities">Activities</NavLink>
          <NavLink to="/schedules">Schedules</NavLink>
          <NavLink to="/streams">Streams</NavLink>
          <NavLink to="/polls">Polls</NavLink>
          <NavLink
            to="/dues"
            aria-label={isAdmin && clarificationCount > 0 ? `Dues, ${clarificationCount} clarifications` : 'Dues'}
          >
            Dues
            {isAdmin && clarificationCount > 0 ? (
              <span className="nav-count">{clarificationCount > 99 ? '99+' : clarificationCount}</span>
            ) : null}
          </NavLink>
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
          <button
            type="button"
            className="shell-nav-cue shell-nav-cue-right"
            aria-label="Show later tabs"
            onClick={() => scrollNavTabs(linksRef.current, 1)}
          />
        </div>
      </nav>
      </div>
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
