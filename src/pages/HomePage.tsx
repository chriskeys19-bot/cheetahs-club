import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../auth/useAuth.ts'
import { useViewing } from '../components/viewing-context.ts'
import { announcementMatchesTeams, eventForChildTeams, parentOnlyAccount, showingOneSide, supporterAccount } from '../lib/guardians.ts'
import { GameCard } from '../components/GameCard.tsx'
import { RichText } from '../components/RichText.tsx'
import { ThisWeek } from '../components/ThisWeek.tsx'
import { WelcomeQuote } from '../components/WelcomeQuote.tsx'
import { VenmoPayLink } from '../components/VenmoPayLink.tsx'
import { loadAnnouncements } from '../lib/announcements.ts'
import { leadAnnouncement } from '../lib/announcementWindow.ts'
import { formatDateOnly, pacificWeekBounds } from '../lib/format.ts'
import { formatCents } from '../lib/money.ts'
import { eventsInPacificWeek, isCheetahsLeagueGame, loadSchedule } from '../lib/schedules.ts'
import { loadSplitwiseHome, type SplitwiseHome } from '../lib/splitwise.ts'
import { splitwiseSyncLabel } from '../lib/splitwiseSyncLabel.ts'
import { loadTeams } from '../lib/teams.ts'
import { duesVenmoNote, venmoPayHandle } from '../lib/venmo.ts'
import {
  canManageClub,
  displayName,
  roleLabel,
  type Announcement,
  type ScheduleEvent,
  type Team,
} from '../lib/types.ts'

export function HomePage() {
  const { session, profile, accountProfile, profileReady, profileError } = useAuth()
  const viewing = useViewing()
  const [dues, setDues] = useState<SplitwiseHome | null>(null)
  const [teams, setTeams] = useState<Team[]>([])
  const [teamError, setTeamError] = useState<string | null>(null)
  const [announcementRows, setAnnouncementRows] = useState<Announcement[]>([])
  const [schedule, setSchedule] = useState<ScheduleEvent[]>([])
  const [boardReady, setBoardReady] = useState(false)
  const [boardError, setBoardError] = useState<string | null>(null)
  const [scheduleError, setScheduleError] = useState<string | null>(null)
  const [asOf, setAsOf] = useState<number | null>(null)
  const [boardNow, setBoardNow] = useState<Date | null>(null)
  const [week, setWeek] = useState<{ start: string; end: string } | null>(null)

  useEffect(() => {
    let cancelled = false
    loadTeams().then(({ teams: next, error }) => {
      if (cancelled) return
      setTeams(next)
      setTeamError(error)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    Promise.all([loadAnnouncements(), loadSchedule()]).then(([announcements, schedule]) => {
      if (cancelled) return
      setAnnouncementRows(announcements.rows)
      setBoardNow(new Date())
      setSchedule(schedule.rows)
      setBoardError(announcements.error)
      setScheduleError(schedule.error)
      setWeek(pacificWeekBounds(new Date()))
      setAsOf(Date.now())
      setBoardReady(true)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!profileReady || !session) return
    let cancelled = false
    loadSplitwiseHome(session.user.id, canManageClub(profile?.role)).then((home) => {
      if (!cancelled) setDues(home)
    })
    return () => {
      cancelled = true
    }
  }, [profileReady, session, profile?.role])

  const oneSide = showingOneSide(viewing)
  const childTeams = teams.filter((team) => viewing.teamIds.includes(team.id))
  const scopedAnnouncements = oneSide
    ? announcementRows.filter((row) => announcementMatchesTeams(row.title, row.body, childTeams))
    : announcementRows
  const notice = boardNow ? leadAnnouncement(scopedAnnouncements, boardNow) : null
  const announcementCount = scopedAnnouncements.length
  const leagueGames = schedule.filter((event) => {
    if (event.event_type !== 'league_game') return false
    if (teams.length === 0) return true
    return isCheetahsLeagueGame(event, teams.find((team) => team.id === event.team_id)?.slug ?? null)
  })
  const scopedGames = oneSide
    ? leagueGames.filter((event) => eventForChildTeams(event, viewing.teamIds))
    : leagueGames
  const thisWeek = week ? eventsInPacificWeek(scopedGames, week.start, week.end) : []
  const upcoming = scopedGames
    .filter((event) => asOf === null || new Date(event.starts_at).getTime() >= asOf)
    .slice(0, 3)
  const venmoUsername = dues
    ? venmoPayHandle({ venmoUsername: dues.venmoUsername, syncedAt: dues.syncedAt })
    : null
  const staff = canManageClub(profile?.role)
  function onVideoSaved(eventId: string, videoUrl: string | null) {
    setSchedule((rows) => rows.map((row) => (row.id === eventId ? { ...row, video_url: videoUrl } : row)))
  }
  const name = displayName(profile, session?.user.email)
  const roleLine = supporterAccount(accountProfile)
    ? 'You are signed in as a club member. This is the whole club: every side, with no dues and no team tools.'
    : parentOnlyAccount(accountProfile)
      ? 'You are signed in as a parent.'
      : profile
        ? `You are signed in as ${roleLabel(profile.role).toLowerCase()}.`
        : profileError
          ? 'Your club role could not be loaded.'
          : 'Checking your club role…'

  return (
    <div className="page home-page">
      <WelcomeQuote />
      <header className="page-intro">
        <p className="kicker">Clubhouse</p>
        <h1 id="home-heading" tabIndex={-1}>
          Welcome, {name}
        </h1>
        <p className="lede">{roleLine}</p>
        {profile && staff ? (
          <p className="fine-print">
            <Link to="/invites">Invite a player or add them to a side</Link>
          </p>
        ) : null}
      </header>
      <div className="home-main">
      {week ? (
        <ThisWeek
          events={scheduleError ? [] : thisWeek}
          teams={teams}
          loading={!boardReady}
          error={scheduleError}
          start={week.start}
          end={week.end}
          asOf={asOf}
          canEdit={staff}
          onVideoSaved={onVideoSaved}
        />
      ) : (
        <section className="panel week-panel" aria-labelledby="week-heading">
          <div className="section-heading">
            <p className="kicker">This week</p>
            <h2 id="week-heading">What&apos;s happening this week</h2>
          </div>
          <p className="empty-copy">Loading this week…</p>
        </section>
      )}
      </div>
      <aside className="home-aside">
      {viewing.clubWide && !viewing.supporter ? (
        <p className="fine-print">Showing every side.</p>
      ) : null}
      {viewing.viewingChild && !viewing.clubWide ? (
        <section className="panel home-dues" aria-labelledby="home-dues-heading">
          <div className="section-heading">
            <p className="kicker">Dues</p>
            <h2 id="home-dues-heading">{viewing.subjectName ?? 'Player'}</h2>
          </div>
          <p>My dues shows {viewing.subjectName ?? 'this player'}’s sheet balance. Paid and Need clarification are recorded for them.</p>
          <p className="fine-print">
            <Link to="/dues">Open dues</Link>
          </p>
        </section>
      ) : null}
      {dues && !viewing.viewingChild && viewing.selfIsPlayer ? (
        <section className="panel home-dues" aria-labelledby="home-dues-heading">
          <div className="section-heading">
            <p className="kicker">Dues</p>
            <h2 id="home-dues-heading">Splitwise</h2>
          </div>
          {dues.netCents === null ? (
            <p>Your sign-in email is not on the latest Splitwise list. A captain can match it and refresh.</p>
          ) : dues.netCents < 0 ? (
            <>
              <p className="money-line">
                <span>You owe {formatCents(-dues.netCents)}</span>
              </p>
              {venmoUsername ? (
                <>
                  <p className="fine-print">
                    Pay the club on Venmo. A captain records it in Splitwise, which is the ledger. This app does not mark
                    the balance paid.
                  </p>
                  <VenmoPayLink
                    username={venmoUsername}
                    amountCents={-dues.netCents}
                    note={duesVenmoNote(dues.groupName ?? 'Splitwise')}
                  />
                </>
              ) : (
                <p className="fine-print">
                  A captain records payments in Splitwise, which is the ledger. This app does not mark the balance paid.
                </p>
              )}
            </>
          ) : dues.netCents > 0 ? (
            <p>The group owes you {formatCents(dues.netCents)}.</p>
          ) : (
            <p>You&apos;re settled on the Splitwise ledger.</p>
          )}
          <p className="fine-print">
            {splitwiseSyncLabel({
              syncedAt: dues.syncedAt,
              lastAttemptFailed: dues.lastAttemptFailed,
              lastAttemptAt: dues.lastAttemptAt,
            })}
          </p>
          {staff && dues.owedByMembersCents !== null ? (
            <p className="fine-print">
              Members owe {formatCents(dues.owedByMembersCents)}
              {dues.owedToMembersCents !== null ? `, and are owed ${formatCents(dues.owedToMembersCents)}` : ''}. That
              rollup is staff-only.
            </p>
          ) : null}
          <p className="fine-print">
            <Link to="/dues">Open dues</Link>
          </p>
        </section>
      ) : null}
      <Link className="home-feedback" to="/feedback">
        <span>Feature request / feedback on the app</span>
        <span className="home-feedback-go" aria-hidden="true">
          Open
        </span>
      </Link>
      <section className="panel home-sides" aria-labelledby="sides-heading">
        <div className="section-heading">
          <p className="kicker">Squads</p>
          <h2 id="sides-heading">The sides</h2>
        </div>
        {teamError ? (
          <p className="banner banner-error" role="alert">
            {teamError}
          </p>
        ) : null}
        <ul className="team-grid">
          {teams.map((team) => (
            <li key={team.id}>
              <Link className="team-card" to={`/schedules?side=${team.slug}`}>
                <p className="team-slug">{team.slug}</p>
                <p className="team-name">{team.name}</p>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <section className="panel home-notice" aria-labelledby="board-heading">
        <div className="section-heading">
          <p className="kicker">Noticeboard</p>
          <h2 id="board-heading">From the club</h2>
        </div>
        {boardError ? (
          <p className="banner banner-error" role="alert">
            {boardError}
          </p>
        ) : null}
        {!boardReady ? <p className="empty-copy">Loading the board…</p> : null}
        {boardReady && notice ? (
          <article className="info-card">
            <div className="tag-row">
              {notice.pinned ? <span className="tag tag-gold">Pinned</span> : null}
              {notice.relevant_until ? (
                <span className="tag tag-sentence">Through {formatDateOnly(notice.relevant_until)}</span>
              ) : null}
            </div>
            <RichText value={notice.title} as="h3" />
            <RichText value={notice.body} className="clamp" />
          </article>
        ) : null}
        {boardReady && !notice && !boardError ? (
          <p className="empty-copy">
            {announcementCount > 0 ? 'No current announcements. Older notes are on the board.' : 'No announcements yet.'}
          </p>
        ) : null}
        {upcoming.length > 0 ? (
          <ul className="card-list tiles">
            {upcoming.map((fixture) => {
              const side = teams.find((team) => team.id === fixture.team_id)
              return (
                <GameCard
                  key={fixture.id}
                  event={fixture}
                  sideName={side?.name ?? null}
                  teamSlug={side?.slug ?? null}
                  asOf={asOf}
                  canEdit={staff}
                  onVideoSaved={(videoUrl) => onVideoSaved(fixture.id, videoUrl)}
                />
              )
            })}
          </ul>
        ) : null}
        <p className="fine-print">
          <Link to="/announcements">Announcements</Link>
          {' · '}
          <Link to="/activities">Activities</Link>
          {' · '}
          <Link to="/schedules">Schedules</Link>
          {' · '}
          <Link to="/polls">Polls</Link>
          {' · '}
          <Link to="/dues">Dues</Link>
        </p>
      </section>
      </aside>
    </div>
  )
}
