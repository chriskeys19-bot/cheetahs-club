import { pacificDateInput } from './format.ts'
import { visibleText } from './richText.ts'

/** Posted within this many Pacific calendar days, a note with no tighter date stays current. */
export const ANNOUNCEMENT_RECENT_DAYS = 14

/** A date written on the note keeps it current through this many days ahead, including today. */
export const ANNOUNCEMENT_LOOKAHEAD_DAYS = 21

/** Older notes revealed each time someone asks for more history. */
export const OLDER_ANNOUNCEMENT_PAGE = 6

export type AnnouncementTiming = {
  pinned: boolean
  created_at: string
  title: string
  body: string
  /** Last Pacific calendar day the note stays current, inclusive. Null uses the rules below. */
  relevant_until?: string | null
}

/**
 * Current board, on the Pacific calendar:
 * 1. A relevant-until date is the last day the note stays up, even when pinned.
 * 2. Otherwise a pin stays up.
 * 3. Otherwise a date in the title keeps the note up when that day is today
 *    through the next 21 days. A title date that has already passed drops it,
 *    even if it was posted this week. Playing XIs are titled with the match day.
 * 4. Otherwise a date in the body can keep an older note up for that same
 *    window. A past date in the body does not hide a recent note.
 * 5. Otherwise the note stays up for 14 days after the Pacific day it was posted.
 */
export function isCurrentAnnouncement(row: AnnouncementTiming, now: Date): boolean {
  const today = pacificDateInput(now)
  if (!isCalendarDate(today)) return false

  const until = calendarDay(row.relevant_until)
  if (until) return until >= today
  if (row.pinned) return true

  const horizon = addCalendarDays(today, ANNOUNCEMENT_LOOKAHEAD_DAYS)
  const titleDates = datesInText(visibleText(row.title))
  if (titleDates.length > 0) {
    if (titleDates.some((date) => date >= today && date <= horizon)) return true
    if (titleDates.every((date) => date < today)) return false
  } else if (datesInText(visibleText(row.body)).some((date) => date >= today && date <= horizon)) {
    return true
  }

  const created = pacificDateInput(new Date(row.created_at))
  if (!isCalendarDate(created)) return false
  return created >= addCalendarDays(today, -ANNOUNCEMENT_RECENT_DAYS)
}

export function leadAnnouncement<T extends AnnouncementTiming>(rows: T[], now: Date): T | null {
  return rows.find((row) => isCurrentAnnouncement(row, now)) ?? null
}

export function partitionAnnouncements<T extends AnnouncementTiming>(
  rows: T[],
  now: Date,
): { current: T[]; older: T[] } {
  const current: T[] = []
  const older: T[] = []
  for (const row of rows) {
    if (isCurrentAnnouncement(row, now)) current.push(row)
    else older.push(row)
  }
  older.sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0))
  return { current, older }
}

export type AnnouncementMonthGroup<T> = {
  key: string
  label: string
  rows: T[]
}

/** Groups rows that are already newest-first. Each group keeps that order. */
export function groupAnnouncementsByMonth<T extends { created_at: string }>(rows: T[]): AnnouncementMonthGroup<T>[] {
  const groups: AnnouncementMonthGroup<T>[] = []
  for (const row of rows) {
    const day = pacificDateInput(new Date(row.created_at))
    const key = isCalendarDate(day) ? day.slice(0, 7) : 'undated'
    const last = groups[groups.length - 1]
    if (last && last.key === key) {
      last.rows.push(row)
      continue
    }
    groups.push({ key, label: monthLabel(key), rows: [row] })
  }
  return groups
}

export function isCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 2000 || year > 2100) return false
  const utc = new Date(Date.UTC(year, month - 1, day))
  return utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day
}

const MONTH =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?'

const MONTH_NUMBER: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
}

function datesInText(value: string): string[] {
  const found = new Set<string>()
  const monthFirst = new RegExp(`\\b(${MONTH})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b,?\\s+(\\d{4})\\b`, 'gi')
  const dayFirst = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH})\\.?\\b,?\\s+(\\d{4})\\b`, 'gi')
  const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/g

  for (const match of value.matchAll(monthFirst)) {
    addDate(found, match[3], match[1], match[2])
  }
  for (const match of value.matchAll(dayFirst)) {
    addDate(found, match[3], match[2], match[1])
  }
  for (const match of value.matchAll(iso)) {
    const day = `${match[1]}-${match[2]}-${match[3]}`
    if (isCalendarDate(day)) found.add(day)
  }
  return [...found]
}

function addDate(found: Set<string>, yearText: string | undefined, monthText: string | undefined, dayText: string | undefined) {
  if (!yearText || !monthText || !dayText) return
  const month = MONTH_NUMBER[monthText.toLowerCase()]
  if (!month) return
  const day = `${yearText}-${String(month).padStart(2, '0')}-${dayText.padStart(2, '0')}`
  if (isCalendarDate(day)) found.add(day)
}

function calendarDay(value: string | null | undefined): string | null {
  if (!value) return null
  const day = value.slice(0, 10)
  return isCalendarDate(day) ? day : null
}

function addCalendarDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number)
  const utc = new Date(Date.UTC(year, month - 1, day))
  utc.setUTCDate(utc.getUTCDate() + days)
  return utc.toISOString().slice(0, 10)
}

function monthLabel(key: string): string {
  if (!/^\d{4}-\d{2}$/.test(key)) return 'Undated'
  const [year, month] = key.split('-').map(Number)
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  )
}
