import { actionError } from './errors.ts'
import {
  duesResponsesUnavailable,
  duesResponsesUnavailableMessage,
  parsePlayerResponses,
  type PlayerResponse,
  type ResponseDraft,
} from './duesResponses.ts'
import { supabase } from './supabase.ts'

const responseColumns =
  'id, profile_id, kind, status, balance_cents, note, reply, covers, created_at, updated_at, reviewed_by, reviewed_at, acted_by'
const responseColumnsLegacy =
  'id, profile_id, kind, status, balance_cents, note, reply, covers, created_at, updated_at, reviewed_by, reviewed_at'

const CHANGED = 'cheetahs-dues-responses-changed'

export function notifyDuesResponsesChanged(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(CHANGED))
}

export function onDuesResponsesChanged(listener: () => void): () => void {
  window.addEventListener(CHANGED, listener)
  return () => window.removeEventListener(CHANGED, listener)
}

export type PlayerResponseLoad = {
  responses: PlayerResponse[]
  unavailable: boolean
  error: string | null
}

function responseError(message: string): string {
  if (duesResponsesUnavailable(message)) return duesResponsesUnavailableMessage()
  const lower = message.toLowerCase()
  if (lower.includes('note is too long') || lower.includes('reply is too long') || lower.includes('too long')) {
    return 'Shorten the note and try again.'
  }
  if (lower.includes('only an open response')) return 'That response is no longer open, so it cannot be changed.'
  if (lower.includes('only a paid response')) return 'Only a Paid response can be checked against Chase.'
  if (lower.includes('only a clarification')) return 'Only a clarification can be resolved.'
  if (lower.includes('one_open') || lower.includes('duplicate')) {
    return 'You already have an open response. Undo it, or replace it.'
  }
  if (lower.includes('row-level security') || lower.includes('permission denied') || lower.includes('not allowed')) {
    return 'That dues response was not allowed.'
  }
  if (lower.includes('cover')) return 'Those lines could not be saved.'
  return actionError(message)
}

export async function loadPlayerResponses(profileId: string | null): Promise<PlayerResponseLoad> {
  if (!supabase) return { responses: [], unavailable: false, error: 'Supabase is not configured.' }
  let query = supabase.from('dues_player_responses').select(responseColumns).order('created_at', { ascending: false }).limit(1000)
  if (profileId) query = query.eq('profile_id', profileId)
  const first = await query
  let data: unknown = first.data
  let error = first.error
  if (error && /acted_by/i.test(error.message)) {
    let legacy = supabase.from('dues_player_responses').select(responseColumnsLegacy).order('created_at', { ascending: false }).limit(1000)
    if (profileId) legacy = legacy.eq('profile_id', profileId)
    const second = await legacy
    data = second.data
    error = second.error
  }
  if (error) {
    if (duesResponsesUnavailable(error.message)) return { responses: [], unavailable: true, error: null }
    return { responses: [], unavailable: false, error: responseError(error.message) }
  }
  const responses = parsePlayerResponses(data)
  const actorIds = [...new Set(responses.map((row) => row.actedBy).filter((id): id is string => Boolean(id)))]
  if (actorIds.length > 0) {
    const names = await supabase.from('profiles').select('id, full_name').in('id', actorIds)
    if (!names.error && Array.isArray(names.data)) {
      const byId = new Map<string, string>()
      for (const item of names.data) {
        if (!item || typeof item !== 'object') continue
        const row = item as { id?: unknown; full_name?: unknown }
        if (typeof row.id === 'string' && typeof row.full_name === 'string' && row.full_name.trim()) {
          byId.set(row.id, row.full_name.trim())
        }
      }
      for (const response of responses) {
        if (response.actedBy) response.actorName = byId.get(response.actedBy) ?? null
      }
    }
  }
  return { responses, unavailable: false, error: null }
}

export async function openClarificationCount(): Promise<number> {
  if (!supabase) return 0
  const { count, error } = await supabase
    .from('dues_player_responses')
    .select('id', { count: 'exact', head: true })
    .eq('kind', 'clarification')
    .eq('status', 'open')
  if (error || count == null) return 0
  return count
}

function coverPayload(draft: ResponseDraft) {
  return draft.covers.map((cover) => ({
    kind: cover.kind,
    label: cover.label,
    sheet_row: cover.sheetRow,
    game_date: cover.gameDate,
  }))
}

async function changed(
  result: { data: unknown; error: { message: string } | null },
  emptyMessage: string,
): Promise<string | null> {
  if (result.error) return responseError(result.error.message)
  if (!Array.isArray(result.data) || result.data.length === 0) return emptyMessage
  notifyDuesResponsesChanged()
  return null
}

export async function savePlayerResponse(
  draft: ResponseDraft,
  openId: string | null,
  profileId?: string | null,
): Promise<string | null> {
  if (!supabase) return 'Supabase is not configured.'
  const payload: Record<string, unknown> = {
    kind: draft.kind,
    balance_cents: draft.balanceCents,
    note: draft.kind === 'clarification' ? draft.note : null,
    covers: draft.kind === 'clarification' ? coverPayload(draft) : [],
  }
  if (profileId) payload.profile_id = profileId
  const query = openId
    ? supabase.from('dues_player_responses').update(payload).eq('id', openId).eq('status', 'open')
    : supabase.from('dues_player_responses').insert(payload)
  const { data, error } = await query.select('id')
  return changed({ data, error }, openId ? 'That response is no longer open.' : 'That response could not be saved.')
}

export async function undoPlayerResponse(id: string): Promise<string | null> {
  if (!supabase) return 'Supabase is not configured.'
  const { data, error } = await supabase.from('dues_player_responses').delete().eq('id', id).eq('status', 'open').select('id')
  return changed({ data, error }, 'That response is no longer open.')
}

export async function verifyPlayerResponse(id: string): Promise<string | null> {
  if (!supabase) return 'Supabase is not configured.'
  const { data, error } = await supabase
    .from('dues_player_responses')
    .update({ status: 'verified' })
    .eq('id', id)
    .eq('status', 'open')
    .eq('kind', 'paid')
    .select('id')
  return changed({ data, error }, 'That paid response is no longer open.')
}

export async function missPlayerResponse(id: string): Promise<string | null> {
  if (!supabase) return 'Supabase is not configured.'
  const { data, error } = await supabase
    .from('dues_player_responses')
    .update({ status: 'not_found' })
    .eq('id', id)
    .eq('status', 'open')
    .eq('kind', 'paid')
    .select('id')
  return changed({ data, error }, 'That paid response is no longer open.')
}

export async function resolvePlayerResponse(id: string, reply: string): Promise<string | null> {
  if (!supabase) return 'Supabase is not configured.'
  const note = reply.trim()
  if (note.length > 500) return 'Keep the reply under 500 characters.'
  const { data, error } = await supabase
    .from('dues_player_responses')
    .update({ status: 'resolved', reply: note.length > 0 ? note : null })
    .eq('id', id)
    .eq('status', 'open')
    .eq('kind', 'clarification')
    .select('id')
  return changed({ data, error }, 'That clarification is no longer open.')
}
