import assert from 'node:assert/strict'
import test from 'node:test'
import {
  groupAnnouncementsByMonth,
  isCurrentAnnouncement,
  leadAnnouncement,
  partitionAnnouncements,
  type AnnouncementTiming,
} from './announcementWindow.ts'

const NOW = new Date('2026-12-05T20:00:00Z')

function note(patch: Partial<AnnouncementTiming> & Pick<AnnouncementTiming, 'title' | 'created_at'>): AnnouncementTiming {
  return {
    body: '',
    pinned: false,
    relevant_until: null,
    ...patch,
  }
}

test('a pinned note stays current when it has no end date', () => {
  const row = note({
    title: 'CHEETAHS GAMMA – PLAYING XI FOR SUNDAY, NOV 8TH 2026!',
    created_at: '2026-11-07T20:00:00Z',
    pinned: true,
  })
  assert.equal(isCurrentAnnouncement(row, NOW), true)
})

test('a relevant-until date is the last day, including for a pin', () => {
  const pinned = note({
    title: 'Club rule',
    created_at: '2026-10-01T20:00:00Z',
    pinned: true,
    relevant_until: '2026-12-04',
  })
  const open = note({
    title: 'CHEETAHS GAMMA – PLAYING XI FOR SUNDAY, NOV 22nd 2026!',
    created_at: '2026-11-21T20:00:00Z',
    relevant_until: '2026-12-05',
  })
  assert.equal(isCurrentAnnouncement(pinned, NOW), false)
  assert.equal(isCurrentAnnouncement(open, NOW), true)
})

test('the live board keeps the Dec 6 playing XI and files November match notes as older', () => {
  const current = note({
    title: '<p>CHEETAHS GAMMA – PLAYING XI FOR SUNDAY, DEC 6th 2026!</p>',
    created_at: '2026-12-05T20:00:00Z',
    pinned: true,
  })
  const november = note({
    title: 'CHEETAHS GAMMA – PLAYING XI FOR SUNDAY, NOV 22nd 2026!',
    created_at: '2026-11-21T20:00:00Z',
  })
  const alpha = note({
    title: 'Alpha - Playing XI for Sunday 8:45 AM game vs Tracy Centurions on Nov 8, 2026 @ Birch Grove',
    created_at: '2026-11-06T20:00:00Z',
  })
  assert.equal(isCurrentAnnouncement(current, NOW), true)
  assert.equal(isCurrentAnnouncement(november, NOW), false)
  assert.equal(isCurrentAnnouncement(alpha, NOW), false)
})

test('a past title date drops a note even when it was posted within two weeks', () => {
  const row = note({
    title: 'Cheetahs Alpha – Playing XI for Saturday, Nov 21st 2026!',
    created_at: '2026-11-21T20:00:00Z',
  })
  assert.equal(isCurrentAnnouncement(row, NOW), false)
})

test('a title date in the next three weeks keeps an older note', () => {
  const upcoming = note({
    title: 'Cheetahs Beta – Playing XI for Sunday, Dec 20th 2026!',
    created_at: '2026-11-01T20:00:00Z',
  })
  const tooFar = note({
    title: 'Cheetahs Beta – Playing XI for Saturday, Jan 30th 2027!',
    created_at: '2026-11-01T20:00:00Z',
  })
  const farButFresh = note({
    title: 'Cheetahs Beta – Playing XI for Saturday, Jan 30th 2027!',
    created_at: '2026-12-04T20:00:00Z',
  })
  assert.equal(isCurrentAnnouncement(upcoming, NOW), true)
  assert.equal(isCurrentAnnouncement(tooFar, NOW), false)
  assert.equal(isCurrentAnnouncement(farButFresh, NOW), true)
})

test('a note with no date stays for 14 Pacific days', () => {
  const edge = note({ title: 'Nets moved', created_at: '2026-11-21T20:00:00Z' })
  const older = note({ title: 'Nets moved', created_at: '2026-11-20T20:00:00Z' })
  assert.equal(isCurrentAnnouncement(edge, NOW), true)
  assert.equal(isCurrentAnnouncement(older, NOW), false)
})

test('a future date in the body keeps an older note, and a past one does not hide a fresh note', () => {
  const deadline = note({
    title: 'Umpiring Certification NCCA',
    body: 'Finish the course by Dec 20, 2026.',
    created_at: '2026-11-06T20:00:00Z',
  })
  const passed = note({
    title: 'Umpiring Certification NCCA',
    body: 'Sessions on Nov 13, 2026 and Nov 15th 2026.',
    created_at: '2026-11-06T20:00:00Z',
  })
  const thanks = note({
    title: 'Thanks for turning up',
    body: 'Great match on Nov 22nd 2026.',
    created_at: '2026-12-04T20:00:00Z',
  })
  assert.equal(isCurrentAnnouncement(deadline, NOW), true)
  assert.equal(isCurrentAnnouncement(passed, NOW), false)
  assert.equal(isCurrentAnnouncement(thanks, NOW), true)
})

test('home leads with the first current note and history is newest first by month', () => {
  const stale = note({
    title: 'Cheetahs Beta – Playing XI for Saturday, Nov 7th 2026!',
    created_at: '2026-11-06T20:00:00Z',
  })
  const fresh = note({
    title: 'CHEETAHS GAMMA – PLAYING XI FOR SUNDAY, DEC 6th 2026!',
    created_at: '2026-12-05T18:00:00Z',
    pinned: true,
  })
  const october = note({ title: 'Old nets', created_at: '2026-10-02T20:00:00Z' })
  const rows = [stale, fresh, october]
  assert.equal(leadAnnouncement(rows, NOW)?.title, fresh.title)
  const { current, older } = partitionAnnouncements([fresh, stale, october], NOW)
  assert.deepEqual(current.map((row) => row.created_at), [fresh.created_at])
  assert.deepEqual(older.map((row) => row.created_at), [stale.created_at, october.created_at])
  const groups = groupAnnouncementsByMonth(older)
  assert.deepEqual(
    groups.map((group) => group.label),
    ['November 2026', 'October 2026'],
  )
  assert.equal(groups[0]?.rows.length, 1)
})
