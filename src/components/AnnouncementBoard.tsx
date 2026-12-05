import { useState } from 'react'
import { RichText } from './RichText.tsx'
import {
  groupAnnouncementsByMonth,
  OLDER_ANNOUNCEMENT_PAGE,
  partitionAnnouncements,
} from '../lib/announcementWindow.ts'
import { formatDateOnly, formatPacific } from '../lib/format.ts'
import type { Announcement } from '../lib/types.ts'

export function AnnouncementBoard({
  rows,
  error,
  now,
  canEdit,
  pendingId,
  onTogglePin,
  onEdit,
  onDelete,
}: {
  rows: Announcement[] | null
  error: string | null
  now: Date
  canEdit: (row: Announcement) => boolean
  pendingId: string | null
  onTogglePin: (row: Announcement) => void
  onEdit: (row: Announcement) => void
  onDelete: (row: Announcement) => void
}) {
  const [open, setOpen] = useState(false)
  const [shown, setShown] = useState(OLDER_ANNOUNCEMENT_PAGE)
  const { current, older } = rows ? partitionAnnouncements(rows, now) : { current: [], older: [] }
  const visibleOlder = older.slice(0, shown)
  const hiddenOlder = older.length - visibleOlder.length
  const months = groupAnnouncementsByMonth(visibleOlder)

  function toggleHistory() {
    setOpen((value) => !value)
    setShown(OLDER_ANNOUNCEMENT_PAGE)
  }

  return (
    <section className="panel" aria-labelledby="announcements-heading">
      <div className="section-heading">
        <p className="kicker">Current</p>
        <h2 id="announcements-heading">The board</h2>
      </div>
      {rows === null && !error ? <p className="empty-copy">Loading announcements…</p> : null}
      {error ? (
        <p className="banner banner-error" role="alert">
          {error}
        </p>
      ) : null}
      {rows && current.length === 0 && older.length === 0 && !error ? (
        <p className="empty-copy">No announcements yet.</p>
      ) : null}
      {rows && current.length === 0 && older.length > 0 && !error ? (
        <p className="empty-copy">Nothing current for the coming weeks.</p>
      ) : null}
      {current.length > 0 ? (
        <ul className="card-list tiles board-current">
          {current.map((row) => (
            <AnnouncementCard
              key={row.id}
              row={row}
              canEdit={canEdit(row)}
              pending={pendingId === row.id}
              onTogglePin={() => onTogglePin(row)}
              onEdit={() => onEdit(row)}
              onDelete={() => onDelete(row)}
            />
          ))}
        </ul>
      ) : null}
      {older.length > 0 ? (
        <div className="history-fold">
          <button
            type="button"
            className="history-toggle"
            aria-expanded={open}
            aria-controls="older-announcements"
            onClick={toggleHistory}
          >
            {open ? 'Hide older announcements' : `Show older announcements (${older.length})`}
          </button>
          {open ? (
            <div id="older-announcements" className="history-list">
              {months.map((month) => (
                <section key={month.key} className="history-month" aria-labelledby={`older-month-${month.key}`}>
                  <h3 id={`older-month-${month.key}`} className="history-month-label">
                    {month.label}
                  </h3>
                  <ul className="card-list">
                    {month.rows.map((row) => (
                      <AnnouncementCard
                        key={row.id}
                        row={row}
                        canEdit={canEdit(row)}
                        pending={pendingId === row.id}
                        onTogglePin={() => onTogglePin(row)}
                        onEdit={() => onEdit(row)}
                        onDelete={() => onDelete(row)}
                      />
                    ))}
                  </ul>
                </section>
              ))}
              {hiddenOlder > 0 ? (
                <button type="button" className="history-more" onClick={() => setShown((value) => value + OLDER_ANNOUNCEMENT_PAGE)}>
                  Show earlier announcements ({hiddenOlder})
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}

function AnnouncementCard({
  row,
  canEdit,
  pending,
  onTogglePin,
  onEdit,
  onDelete,
}: {
  row: Announcement
  canEdit: boolean
  pending: boolean
  onTogglePin: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  return (
    <li className="info-card">
      <div className="tag-row">
        {row.pinned ? <span className="tag tag-gold">Pinned</span> : null}
        {row.relevant_until ? <span className="tag tag-sentence">Through {formatDateOnly(row.relevant_until)}</span> : null}
        <span className="fine-print">{formatPacific(row.created_at)}</span>
      </div>
      <RichText value={row.title} as="h3" />
      <RichText value={row.body} />
      {canEdit ? (
        <div className="card-actions">
          <button type="button" className="button button-quiet" onClick={onTogglePin} disabled={pending}>
            {row.pinned ? 'Unpin' : 'Pin'}
          </button>
          <button type="button" className="button button-quiet" onClick={onEdit}>
            Edit
          </button>
          <button type="button" className="button button-quiet" onClick={onDelete} disabled={pending}>
            Delete
          </button>
        </div>
      ) : null}
    </li>
  )
}
