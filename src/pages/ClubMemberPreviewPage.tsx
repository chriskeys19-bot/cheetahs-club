import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Crest } from '../components/Crest.tsx'
import { ClubScopeSwitcher } from '../components/ClubScopeSwitcher.tsx'

const SCREENS = ['signup', 'approval', 'club'] as const
type Screen = (typeof SCREENS)[number]

function screenOf(value: string | null): Screen {
  if (value === 'approval' || value === 'club') return value
  return 'signup'
}

/** Dev-only fixtures for club-member signup, approval copy, and the whole-club view. */
export function ClubMemberPreviewPage() {
  const [params, setParams] = useSearchParams()
  const screen = screenOf(params.get('screen'))

  function open(next: Screen) {
    const query = new URLSearchParams(params)
    if (next === 'signup') query.delete('screen')
    else query.set('screen', next)
    setParams(query, { replace: true })
  }

  return (
    <div>
      {screen === 'signup' ? <SignupPreview /> : null}
      {screen === 'approval' ? <ApprovalPreview /> : null}
      {screen === 'club' ? <ClubPreview /> : null}
      <nav className="preview-switch" aria-label="Preview screens">
        {SCREENS.map((item) => (
          <button key={item} type="button" className="filter-chip" aria-pressed={screen === item} onClick={() => open(item)}>
            {item === 'signup' ? 'Sign-up' : item === 'approval' ? 'Approval' : 'Whole club'}
          </button>
        ))}
        <Link to="/signup">Live sign-up</Link>
      </nav>
    </div>
  )
}

function SignupPreview() {
  return (
    <div className="login-screen">
      <section className="login-hero">
        <Crest width={200} alt="Cheetahs Cricket Club crest" />
        <div>
          <p className="hero-kicker">Request access</p>
          <h1>Cheetahs Cricket Club</h1>
          <p className="hero-copy">
            Tell us who you are. A captain or admin approves the request before you can see the clubhouse.
          </p>
        </div>
      </section>
      <section className="login-panel">
        <form className="login-card" onSubmit={(event) => event.preventDefault()}>
          <h2>Ask to join</h2>
          <fieldset className="choice-list">
            <legend>I’m a…</legend>
            <label className="choice">
              <input type="radio" name="accountKind" value="player" checked={false} onChange={() => {}} />
              <span>Player</span>
            </label>
            <label className="choice">
              <input type="radio" name="accountKind" value="parent" checked={false} onChange={() => {}} />
              <span>Parent / guardian</span>
            </label>
            <label className="choice">
              <input type="radio" name="accountKind" value="member" checked onChange={() => {}} />
              <span>Club member / supporter</span>
            </label>
          </fieldset>
          <div>
            <h3>Club-wide access</h3>
            <p className="fine-print">
              For supporters, volunteers, alumni, family who are not linked to one player, and sponsors. You see every
              side’s schedule and results, club announcements, and activities. You can send feedback and vote in club
              polls. You are not placed on a side, not charged dues, and not added to Splitwise.
            </p>
          </div>
          <p className="fine-print">An admin or any captain can approve this. There is no side to join.</p>
          <label htmlFor="preview-name">Full name</label>
          <input id="preview-name" name="fullName" defaultValue="Sam Okonkwo" readOnly />
          <label htmlFor="preview-note">Note</label>
          <textarea id="preview-note" name="note" defaultValue="Alumni. I would like the club schedule and announcements." readOnly />
          <button type="button" className="button button-gold button-block">
            Request access
          </button>
        </form>
      </section>
    </div>
  )
}

function ApprovalPreview() {
  return (
    <div className="page">
      <header className="page-intro">
        <p className="kicker">Clubhouse</p>
        <h1>Access requests</h1>
        <p className="lede">
          Admins can approve any request. Captains approve a player onto a side they captain, a parent for a player on
          their side, or a club member with no side. Parents and club members are not placed on a side.
        </p>
      </header>
      <p className="banner banner-success" role="status">
        Sam Okonkwo can now see the club.
      </p>
      <p className="banner banner-success" role="status">
        Priya Shah can now follow their player. They are not on a side.
      </p>
      <section className="panel" aria-labelledby="queue-heading">
        <div className="section-heading">
          <p className="kicker">Waiting</p>
          <h2 id="queue-heading">Pending</h2>
        </div>
        <ul className="card-list tiles">
          <li className="info-card">
            <p className="team-name">Sam Okonkwo</p>
            <p className="fine-print">sam@okonkwo.example</p>
            <p className="fine-print">Club member · no side · 7 Dec 2026</p>
            <p>Club member. Alumni. I would like the club schedule and announcements.</p>
            <p className="fine-print">
              They see the whole club. They are not placed on a side, not charged dues, and not added to Splitwise.
            </p>
            <div className="card-actions">
              <button type="button" className="button button-gold">
                Approve
              </button>
              <button type="button" className="button-quiet">
                Reject
              </button>
            </div>
          </li>
          <li className="info-card">
            <p className="team-name">Priya Shah</p>
            <p className="fine-print">priya@shah.example</p>
            <p className="fine-print">Parent / guardian · Cheetahs Gamma · 6 Dec 2026</p>
            <p>Parent/guardian of Asha Shah.</p>
            <label htmlFor="preview-side">Player’s side</label>
            <select id="preview-side" defaultValue="gamma">
              <option value="gamma">Cheetahs Gamma</option>
            </select>
            <p className="fine-print">They join as a parent. They are not placed on a side and are not charged dues.</p>
            <div className="card-actions">
              <button type="button" className="button button-gold">
                Approve
              </button>
              <button type="button" className="button-quiet">
                Reject
              </button>
            </div>
          </li>
        </ul>
      </section>
    </div>
  )
}

function PreviewTabs() {
  const ref = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ left: false, right: false })
  const [covers, setCovers] = useState({ left: 0, right: 0 })

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const max = el.scrollWidth - el.clientWidth
      const viewLeft = el.scrollLeft
      const viewRight = viewLeft + el.clientWidth
      let left = 0
      let right = 0
      for (const tab of el.querySelectorAll<HTMLElement>('a')) {
        const start = tab.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft
        const end = start + tab.getBoundingClientRect().width
        if (start < viewLeft - 0.5 && end > viewLeft + 0.5) left = Math.max(left, Math.ceil(end - viewLeft))
        if (start < viewRight - 0.5 && end > viewRight + 0.5) right = Math.max(right, Math.ceil(viewRight - start))
      }
      setEdges({ left: viewLeft > 8, right: max - viewLeft > 8 })
      setCovers({ left, right })
    }
    measure()
    void document.fonts.ready.then(measure)
    el.addEventListener('scroll', measure, { passive: true })
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => {
      el.removeEventListener('scroll', measure)
      observer.disconnect()
    }
  }, [])

  function nudge(direction: -1 | 1) {
    const el = ref.current
    if (!el) return
    const tabs = [...el.querySelectorAll<HTMLElement>('a')]
    const max = Math.max(0, el.scrollWidth - el.clientWidth)
    const positions = [0, max, ...tabs.map((tab) => tab.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft)]
    const next =
      direction > 0
        ? positions.find((pos) => pos > el.scrollLeft + 8)
        : [...positions].reverse().find((pos) => pos < el.scrollLeft - 8)
    if (next != null) el.scrollTo({ left: Math.min(max, Math.max(0, next)), behavior: 'auto' })
  }

  return (
    <div
      className={`shell-nav-scroll${edges.left ? ' is-overflow-left' : ''}${edges.right ? ' is-overflow-right' : ''}`}
      style={{ '--cover-left': `${covers.left}px`, '--cover-right': `${covers.right}px` } as CSSProperties}
    >
      <button type="button" className="shell-nav-cue shell-nav-cue-left" aria-label="Show earlier tabs" onClick={() => nudge(-1)} />
      <div className="shell-nav-links" ref={ref}>
        <a href="#home" aria-current="page">
          Home
        </a>
        <a href="#announcements">Announcements</a>
        <a href="#activities">Activities</a>
        <a href="#schedules">Schedules</a>
        <a href="#streams">Streams</a>
        <a href="#polls">Polls</a>
        <a href="#feedback">Feedback</a>
      </div>
      <button type="button" className="shell-nav-cue shell-nav-cue-right" aria-label="Show later tabs" onClick={() => nudge(1)} />
    </div>
  )
}

function ClubPreview() {
  return (
    <div className="shell">
      <div className="shell-chrome">
      <header className="topbar">
        <div className="topbar-brand">
          <span className="brand">
            <Crest width={56} alt="" />
            <span className="brand-text">
              <span className="brand-kicker">Cheetahs</span>
              <span className="brand-name">Cricket Club</span>
            </span>
          </span>
        </div>
        <div className="topbar-user">
          <ClubScopeSwitcher placement="header" clubWide mineLabel="My side" onChange={() => {}} />
          <div className="identity">
            <span className="identity-name">Sam Okonkwo</span>
            <span className="identity-email">sam@okonkwo.example</span>
          </div>
          <span className="role-badge role-member">Club member</span>
        </div>
      </header>
      <nav className="shell-nav" aria-label="Clubhouse">
        <ClubScopeSwitcher placement="menu" clubWide mineLabel="My side" onChange={() => {}} />
        <PreviewTabs />
      </nav>
      </div>
      <div className="view-banner" role="status">
        <p>
          <span className="view-banner-chip">Whole club</span>
          <span className="view-banner-note">Schedules and announcements include every side.</span>
        </p>
      </div>
      <main className="shell-main">
        <div className="page home-page">
          <header className="page-intro">
            <p className="kicker">Clubhouse</p>
            <h1>Welcome, Sam Okonkwo</h1>
            <p className="lede">
              You are signed in as a club member. This is the whole club: every side, with no dues and no team tools.
            </p>
          </header>
          <section className="panel" aria-labelledby="week-heading">
            <div className="section-heading">
              <p className="kicker">This week</p>
              <h2 id="week-heading">Every side</h2>
            </div>
            <ul className="card-list tiles">
              <li className="info-card">
                <p className="kicker">Cheetahs Alpha</p>
                <p className="team-name">vs Peninsula</p>
                <p>Sat 12 Dec · 9:00 · Burlingame · Home</p>
              </li>
              <li className="info-card">
                <p className="kicker">Cheetahs Beta</p>
                <p className="team-name">vs Marin</p>
                <p>Sun 13 Dec · 10:30 · Mill Valley · Away · Won</p>
              </li>
              <li className="info-card">
                <p className="kicker">Cheetahs Gamma</p>
                <p className="team-name">vs Oakland</p>
                <p>Sun 13 Dec · 13:00 · Oakland · Away</p>
              </li>
            </ul>
          </section>
          <section className="panel" aria-labelledby="board-heading">
            <div className="section-heading">
              <p className="kicker">Board</p>
              <h2 id="board-heading">Announcements and the next vote</h2>
            </div>
            <article className="info-card">
              <p className="team-name">Winter nets move to Sunday</p>
              <p>Club-wide. All three sides practice at the same ground this month.</p>
            </article>
            <article className="info-card">
              <p className="team-name">Which ground for the social?</p>
              <p className="fine-print">Your vote counts for you. It is not tied to a side.</p>
              <p>Burlingame · Mill Valley · Oakland</p>
            </article>
          </section>
        </div>
      </main>
    </div>
  )
}
