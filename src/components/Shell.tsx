import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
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

type NavEdges = { left: boolean; right: boolean }
type NavCovers = { left: number; right: number }

function tabElements(scroller: HTMLElement): HTMLElement[] {
  return [...scroller.querySelectorAll<HTMLElement>('a, .nav-copy')]
}

function contentLeft(scroller: HTMLElement, el: HTMLElement): number {
  const scrollerBox = scroller.getBoundingClientRect()
  const elBox = el.getBoundingClientRect()
  return elBox.left - scrollerBox.left + scroller.scrollLeft
}

function readNavEdges(el: HTMLElement): NavEdges {
  const max = el.scrollWidth - el.clientWidth
  return {
    left: el.scrollLeft > 8,
    right: max - el.scrollLeft > 8,
  }
}

/** Width of any tab that is only partly inside the row, so the arrow can cover it. */
function readNavCovers(scroller: HTMLElement): NavCovers {
  const viewLeft = scroller.scrollLeft
  const viewRight = viewLeft + scroller.clientWidth
  let left = 0
  let right = 0
  for (const tab of tabElements(scroller)) {
    const start = contentLeft(scroller, tab)
    const end = start + tab.getBoundingClientRect().width
    if (start < viewLeft - 0.5 && end > viewLeft + 0.5) left = Math.max(left, Math.ceil(end - viewLeft))
    if (start < viewRight - 0.5 && end > viewRight + 0.5) right = Math.max(right, Math.ceil(viewRight - start))
  }
  return { left, right }
}

function snapPositions(scroller: HTMLElement): number[] {
  const max = Math.max(0, scroller.scrollWidth - scroller.clientWidth)
  const positions = [0, max]
  for (const tab of tabElements(scroller)) {
    positions.push(Math.min(max, Math.max(0, contentLeft(scroller, tab))))
  }
  return positions
}

function nearestSnap(scroller: HTMLElement): number {
  const current = scroller.scrollLeft
  let best = 0
  let bestDist = Infinity
  for (const pos of snapPositions(scroller)) {
    const dist = Math.abs(pos - current)
    if (dist < bestDist) {
      best = pos
      bestDist = dist
    }
  }
  return best
}

function scrollNavTabs(scroller: HTMLElement | null, direction: -1 | 1) {
  if (!scroller) return
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const current = scroller.scrollLeft
  const positions = snapPositions(scroller).sort((a, b) => a - b)
  const next =
    direction > 0
      ? positions.find((pos) => pos > current + 8)
      : [...positions].reverse().find((pos) => pos < current - 8)
  if (next == null) return
  scroller.scrollTo({ left: next, behavior: reduced ? 'auto' : 'smooth' })
}

/** Bring the active tab fully into the row, aligned to a tab edge so nothing is cut off on the left. */
function revealActiveTab(scroller: HTMLElement) {
  const active = scroller.querySelector<HTMLElement>('a.active')
  if (!active) {
    const snap = nearestSnap(scroller)
    if (Math.abs(snap - scroller.scrollLeft) > 1) scroller.scrollTo({ left: snap, behavior: 'auto' })
    return
  }
  const width = scroller.clientWidth
  const max = Math.max(0, scroller.scrollWidth - width)
  const activeStart = Math.min(max, Math.max(0, contentLeft(scroller, active)))
  const activeEnd = activeStart + active.getBoundingClientRect().width
  const fitting = snapPositions(scroller).filter((pos) => activeStart >= pos - 1 && activeEnd <= pos + width + 1)
  const target = fitting.length ? Math.max(...fitting) : activeStart
  if (Math.abs(target - scroller.scrollLeft) > 1) scroller.scrollTo({ left: target, behavior: 'auto' })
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
  const [navCovers, setNavCovers] = useState<NavCovers>({ left: 0, right: 0 })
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
    if (window.matchMedia('(max-width: 767px)').matches) revealActiveTab(el)
    setNavEdges(readNavEdges(el))
    setNavCovers(readNavCovers(el))
  }, [location.pathname, staff, isAdmin, accessCount, clarificationCount])

  useEffect(() => {
    const el = linksRef.current
    if (!el) return
    const snapTimer = { id: 0 }
    const update = () => {
      setNavEdges((prev) => {
        const next = readNavEdges(el)
        return prev.left === next.left && prev.right === next.right ? prev : next
      })
      setNavCovers((prev) => {
        const next = readNavCovers(el)
        return prev.left === next.left && prev.right === next.right ? prev : next
      })
    }
    const onScroll = () => {
      update()
      window.clearTimeout(snapTimer.id)
      snapTimer.id = window.setTimeout(() => {
        if (!window.matchMedia('(max-width: 767px)').matches) return
        const snap = nearestSnap(el)
        if (Math.abs(snap - el.scrollLeft) > 1) el.scrollTo({ left: snap, behavior: 'auto' })
        update()
      }, 140)
    }
    update()
    el.addEventListener('scroll', onScroll, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(el)
    for (const child of el.children) observer.observe(child)
    return () => {
      window.clearTimeout(snapTimer.id)
      el.removeEventListener('scroll', onScroll)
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
        <div
          className={`shell-nav-scroll${navEdges.left ? ' is-overflow-left' : ''}${navEdges.right ? ' is-overflow-right' : ''}`}
          style={{ '--cover-left': `${navCovers.left}px`, '--cover-right': `${navCovers.right}px` } as CSSProperties}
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
          <button
            type="button"
            className="shell-nav-cue shell-nav-cue-right"
            aria-label="Show later tabs"
            onClick={() => scrollNavTabs(linksRef.current, 1)}
          />
        </div>
      </nav>
      </div>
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
