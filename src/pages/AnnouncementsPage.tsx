import { useEffect, useState } from 'react'
import { useAuth } from '../auth/useAuth.ts'
import { useViewing } from '../components/viewing-context.ts'
import { announcementMatchesTeams, showingOneSide } from '../lib/guardians.ts'
import { loadTeams } from '../lib/teams.ts'
import { AnnouncementBoard } from '../components/AnnouncementBoard.tsx'
import { AnnouncementForm } from '../components/AnnouncementForm.tsx'
import { ConfirmDialog } from '../components/ConfirmDialog.tsx'
import { RoleNote } from '../components/RoleNote.tsx'
import { loadAnnouncements, removeAnnouncement, saveAnnouncement } from '../lib/announcements.ts'
import { visibleText } from '../lib/richText.ts'
import { canEditItem, canManageClub, type Announcement } from '../lib/types.ts'

export function AnnouncementsPage() {
  const { session, profile, profileReady } = useAuth()
  const viewing = useViewing()
  const [teams, setTeams] = useState<{ id: string; name: string; slug: string }[]>([])
  const staff = canManageClub(profile?.role)
  const userId = session?.user.id ?? null
  const [rows, setRows] = useState<Announcement[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [relevantUntilEnabled, setRelevantUntilEnabled] = useState(false)
  const [token, setToken] = useState(0)
  const [editing, setEditing] = useState<Announcement | null>(null)
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<Announcement | null>(null)
  const [now, setNow] = useState(() => new Date())

  function canEdit(row: Announcement) {
    return canEditItem(profile?.role, userId, row.created_by)
  }

  useEffect(() => {
    let cancelled = false
    loadTeams().then(({ teams: next }) => {
      if (!cancelled) setTeams(next)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    loadAnnouncements().then(({ rows: next, error: nextError, relevantUntilEnabled: dates }) => {
      if (cancelled) return
      setRows(next)
      setError(nextError)
      setRelevantUntilEnabled(dates)
      setNow(new Date())
    })
    return () => {
      cancelled = true
    }
  }, [token])

  function refresh() {
    setEditing(null)
    setRows(null)
    setError(null)
    setToken((value) => value + 1)
  }

  async function togglePin(row: Announcement) {
    setPendingId(row.id)
    const message = await saveAnnouncement({
      id: row.id,
      title: row.title,
      body: row.body,
      pinned: !row.pinned,
      relevantUntil: row.relevant_until,
      writeRelevantUntil: relevantUntilEnabled,
    })
    setPendingId(null)
    if (message) {
      setError(message)
      return
    }
    setToken((value) => value + 1)
  }

  async function onRemove(row: Announcement) {
    setPendingId(row.id)
    const message = await removeAnnouncement(row.id)
    setPendingId(null)
    setConfirming(null)
    if (message) {
      setError(message)
      return
    }
    if (editing?.id === row.id) setEditing(null)
    setToken((value) => value + 1)
  }

  const oneSide = showingOneSide(viewing)
  const childTeams = teams.filter((team) => viewing.teamIds.includes(team.id))
  const shown = !oneSide || !rows
    ? rows
    : rows.filter((row) => announcementMatchesTeams(row.title, row.body, childTeams))

  return (
    <div className="page">
      <header className="page-intro">
        <p className="kicker">Club board</p>
        <h1>Announcements</h1>
        <p className="lede">
          Club-wide notes from captains and admins. The board opens on what is still useful. Older notes stay available
          when you ask for them.
        </p>
        {oneSide ? (
          <p className="fine-print">Showing notes that name {viewing.subjectName ?? 'this player'}’s side.</p>
        ) : viewing.clubWide ? (
          <p className="fine-print">Showing notes for the whole club.</p>
        ) : null}
      </header>
      <RoleNote ready={profileReady} restricted={!staff}>
        Captains and admins post announcements. You can edit or delete a note you posted.
      </RoleNote>
      <div className="desk-split">
        {staff || editing ? (
          <AnnouncementForm
            key={editing?.id ?? 'new'}
            initial={editing}
            showRelevantUntil={relevantUntilEnabled}
            onSaved={refresh}
            onCancel={() => setEditing(null)}
          />
        ) : null}
        <AnnouncementBoard
          rows={shown}
          error={error}
          now={now}
          canEdit={canEdit}
          pendingId={pendingId}
          onTogglePin={(row) => void togglePin(row)}
          onEdit={setEditing}
          onDelete={setConfirming}
        />
      </div>
      {confirming ? (
        <ConfirmDialog
          title={`Delete “${visibleText(confirming.title)}”?`}
          body="This note comes off the board for every member."
          confirmLabel="Delete"
          busy={pendingId === confirming.id}
          onCancel={() => {
            if (pendingId !== confirming.id) setConfirming(null)
          }}
          onConfirm={() => onRemove(confirming)}
        />
      ) : null}
    </div>
  )
}
