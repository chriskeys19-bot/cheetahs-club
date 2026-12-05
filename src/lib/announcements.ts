import { isCalendarDate } from './announcementWindow.ts'
import { actionError } from './errors.ts'
import { supabase } from './supabase.ts'
import type { Announcement } from './types.ts'

const LIST_COLUMNS = 'id, title, body, author_id, pinned, relevant_until, created_at, updated_at'
const LIST_COLUMNS_LEGACY = 'id, title, body, author_id, pinned, created_at, updated_at'

function missingRelevantUntil(message: string): boolean {
  const lower = message.toLowerCase()
  if (!lower.includes('relevant_until')) return false
  return (
    lower.includes('schema cache') ||
    lower.includes('could not find') ||
    lower.includes('does not exist') ||
    lower.includes('column')
  )
}

function relevantDay(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const day = value.slice(0, 10)
  return isCalendarDate(day) ? day : null
}

function parseAnnouncements(value: unknown): Announcement[] {
  if (!Array.isArray(value)) return []
  const rows: Announcement[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    if (
      typeof row.id !== 'string' ||
      typeof row.title !== 'string' ||
      typeof row.body !== 'string' ||
      typeof row.pinned !== 'boolean' ||
      typeof row.created_at !== 'string' ||
      typeof row.updated_at !== 'string'
    ) {
      continue
    }
    const authorId = typeof row.author_id === 'string' ? row.author_id : null
    rows.push({
      id: row.id,
      title: row.title,
      body: row.body,
      pinned: row.pinned,
      relevant_until: relevantDay(row.relevant_until),
      created_at: row.created_at,
      updated_at: row.updated_at,
      author_id: authorId,
      // created_by is kept equal to author_id. Read author_id so the board
      // still loads before that column is added.
      created_by: authorId,
    })
  }
  return rows
}

export async function loadAnnouncements(): Promise<{
  rows: Announcement[]
  error: string | null
  relevantUntilEnabled: boolean
}> {
  if (!supabase) return { rows: [], error: 'Supabase is not configured.', relevantUntilEnabled: false }
  const client = supabase
  const listed = (columns: string) =>
    client
      .from('announcements')
      .select(columns)
      .order('pinned', { ascending: false })
      .order('created_at', { ascending: false })

  const first = await listed(LIST_COLUMNS)
  if (first.error && missingRelevantUntil(first.error.message)) {
    const legacy = await listed(LIST_COLUMNS_LEGACY)
    if (legacy.error) return { rows: [], error: legacy.error.message, relevantUntilEnabled: false }
    return { rows: parseAnnouncements(legacy.data), error: null, relevantUntilEnabled: false }
  }
  if (first.error) return { rows: [], error: first.error.message, relevantUntilEnabled: false }
  return { rows: parseAnnouncements(first.data), error: null, relevantUntilEnabled: true }
}

export async function saveAnnouncement(input: {
  id?: string
  title: string
  body: string
  pinned: boolean
  relevantUntil?: string | null
  /** False omits the column so a database without it still saves the note. */
  writeRelevantUntil?: boolean
}): Promise<string | null> {
  if (!supabase) return 'Supabase is not configured.'
  const client = supabase
  const payload: {
    title: string
    body: string
    pinned: boolean
    relevant_until?: string | null
  } = {
    title: input.title.trim(),
    body: input.body.trim(),
    pinned: input.pinned,
  }
  if (input.writeRelevantUntil) {
    const day = input.relevantUntil?.slice(0, 10) ?? ''
    payload.relevant_until = isCalendarDate(day) ? day : null
  }

  const write = async (body: typeof payload) => {
    const { error } = input.id
      ? await client.from('announcements').update(body).eq('id', input.id)
      : await client.from('announcements').insert(body)
    return error ? error.message : null
  }

  const message = await write(payload)
  if (message && payload.relevant_until !== undefined && missingRelevantUntil(message)) {
    if (payload.relevant_until) {
      return 'The relevant-until date is not on the database yet. Clear that date and save again.'
    }
    const retry = await write({
      title: payload.title,
      body: payload.body,
      pinned: payload.pinned,
    })
    return retry ? actionError(retry) : null
  }
  return message ? actionError(message) : null
}

export async function removeAnnouncement(id: string): Promise<string | null> {
  if (!supabase) return 'Supabase is not configured.'
  const { error } = await supabase.from('announcements').delete().eq('id', id)
  return error ? actionError(error.message) : null
}
