import {
  guardianError,
  guardianSchemaMissing,
  isLinkRelationship,
  isLinkStatus,
  type ChosenPlayer,
  type LinkRelationship,
  type LinkStatus,
} from './guardians.ts'
import { supabase } from './supabase.ts'

export type GuardianLink = {
  id: string
  playerId: string
  playerName: string
  relationship: LinkRelationship
  status: LinkStatus
  requestedAt: string | null
  teamIds: string[]
  teamNames: string[]
}

export type Ward = {
  id: string
  fullName: string
  teamIds: string[]
}

export type GuardianOverview = {
  ready: boolean
  isPlayer: boolean
  isGuardian: boolean
  managed: boolean
  playerCode: string | null
  links: GuardianLink[]
  wards: Ward[]
}

export type DeskLink = {
  id: string
  guardianId: string
  guardianName: string
  playerId: string
  playerName: string
  relationship: LinkRelationship
  status: LinkStatus
  requestedAt: string | null
  playerTeams: string[]
  playerCode: string | null
}

export type GuardianDesk = {
  pending: DeskLink[]
  links: DeskLink[]
}

export type MemberHit = {
  id: string
  fullName: string
  email: string | null
  role: string
  isPlayer: boolean
  isGuardian: boolean
}

const emptyOverview: GuardianOverview = {
  ready: false,
  isPlayer: true,
  isGuardian: false,
  managed: false,
  playerCode: null,
  links: [],
  wards: [],
}

function asTextList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string')
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

export async function guardianFeaturesReady(): Promise<boolean> {
  if (!supabase) return false
  const { data, error } = await supabase.rpc('guardian_features_ready')
  if (error) return false
  return data === true
}

export async function searchPlayers(query: string, scoped: boolean): Promise<{ rows: ChosenPlayer[]; error: string | null }> {
  if (!supabase) return { rows: [], error: 'Supabase is not configured.' }
  const name = scoped ? 'search_players_to_link' : 'search_players_for_signup'
  const args = scoped ? { p_query: query, p_scoped: true } : { p_query: query }
  const { data, error } = await supabase.rpc(name, args)
  if (error) {
    if (guardianSchemaMissing(error.message)) return { rows: [], error: null }
    return { rows: [], error: guardianError(error.message) }
  }
  return { rows: parsePlayers(data), error: null }
}

function parsePlayers(value: unknown): ChosenPlayer[] {
  if (!Array.isArray(value)) return []
  const rows: ChosenPlayer[] = []
  for (const item of value) {
    const row = asRecord(item)
    if (!row || typeof row.id !== 'string') continue
    const fullName = typeof row.full_name === 'string' ? row.full_name.trim() : ''
    if (!fullName) continue
    rows.push({ id: row.id, fullName, teamNames: asTextList(row.team_names) })
  }
  return rows
}

export async function loadGuardianOverview(): Promise<{ overview: GuardianOverview; unavailable: boolean; error: string | null }> {
  if (!supabase) return { overview: emptyOverview, unavailable: false, error: 'Supabase is not configured.' }
  const { data, error } = await supabase.rpc('my_guardian_overview')
  if (error) {
    if (guardianSchemaMissing(error.message)) return { overview: emptyOverview, unavailable: true, error: null }
    return { overview: emptyOverview, unavailable: false, error: guardianError(error.message) }
  }
  const row = asRecord(data)
  if (!row || row.ready !== true) return { overview: emptyOverview, unavailable: true, error: null }
  return {
    overview: {
      ready: true,
      isPlayer: row.is_player !== false,
      isGuardian: row.is_guardian === true,
      managed: row.managed === true,
      playerCode: typeof row.player_code === 'string' ? row.player_code : null,
      links: parseOwnLinks(row.links),
      wards: parseWards(row.wards),
    },
    unavailable: false,
    error: null,
  }
}

function parseOwnLinks(value: unknown): GuardianLink[] {
  if (!Array.isArray(value)) return []
  const rows: GuardianLink[] = []
  for (const item of value) {
    const row = asRecord(item)
    if (!row || typeof row.id !== 'string' || typeof row.player_id !== 'string') continue
    if (!isLinkStatus(row.status)) continue
    rows.push({
      id: row.id,
      playerId: row.player_id,
      playerName: typeof row.player_name === 'string' && row.player_name.trim() ? row.player_name.trim() : 'Player',
      relationship: isLinkRelationship(row.relationship) ? row.relationship : 'parent',
      status: row.status,
      requestedAt: typeof row.requested_at === 'string' ? row.requested_at : null,
      teamIds: asTextList(row.team_ids),
      teamNames: asTextList(row.team_names),
    })
  }
  return rows
}

function parseWards(value: unknown): Ward[] {
  if (!Array.isArray(value)) return []
  const rows: Ward[] = []
  for (const item of value) {
    const row = asRecord(item)
    if (!row || typeof row.id !== 'string') continue
    const fullName = typeof row.full_name === 'string' ? row.full_name.trim() : ''
    if (!fullName) continue
    rows.push({ id: row.id, fullName, teamIds: asTextList(row.team_ids) })
  }
  return rows
}

export async function claimParentSignup(
  links: { playerId: string | null; code: string | null; relationship: LinkRelationship }[],
): Promise<string | null> {
  if (!supabase) return 'Supabase is not configured.'
  const { error } = await supabase.rpc('claim_parent_signup', {
    p_links: links.map((link) => ({
      player_id: link.playerId,
      code: link.code,
      relationship: link.relationship,
    })),
  })
  if (error && guardianSchemaMissing(error.message)) return null
  return error ? guardianError(error.message) : null
}

export async function requestGuardianLink(playerId: string, relationship: LinkRelationship): Promise<string | null> {
  if (!supabase) return 'Supabase is not configured.'
  const { error } = await supabase.rpc('request_guardian_link', {
    p_player_id: playerId,
    p_relationship: relationship,
  })
  return error ? guardianError(error.message) : null
}

export async function loadGuardianDesk(): Promise<{ desk: GuardianDesk | null; unavailable: boolean; error: string | null }> {
  if (!supabase) return { desk: null, unavailable: false, error: 'Supabase is not configured.' }
  const { data, error } = await supabase.rpc('guardian_desk')
  if (error) {
    if (guardianSchemaMissing(error.message)) return { desk: null, unavailable: true, error: null }
    return { desk: null, unavailable: false, error: guardianError(error.message) }
  }
  const row = asRecord(data)
  if (!row) return { desk: null, unavailable: true, error: null }
  return {
    desk: { pending: parseDesk(row.pending, true), links: parseDesk(row.links, false) },
    unavailable: false,
    error: null,
  }
}

function parseDesk(value: unknown, pending: boolean): DeskLink[] {
  if (!Array.isArray(value)) return []
  const rows: DeskLink[] = []
  for (const item of value) {
    const row = asRecord(item)
    if (!row || typeof row.id !== 'string') continue
    if (typeof row.guardian_id !== 'string' || typeof row.player_id !== 'string') continue
    rows.push({
      id: row.id,
      guardianId: row.guardian_id,
      guardianName: typeof row.guardian_name === 'string' && row.guardian_name.trim() ? row.guardian_name.trim() : 'Member',
      playerId: row.player_id,
      playerName: typeof row.player_name === 'string' && row.player_name.trim() ? row.player_name.trim() : 'Player',
      relationship: isLinkRelationship(row.relationship) ? row.relationship : 'parent',
      status: pending ? 'pending' : isLinkStatus(row.status) ? row.status : 'approved',
      requestedAt: typeof row.requested_at === 'string' ? row.requested_at : null,
      playerTeams: asTextList(row.player_teams),
      playerCode: typeof row.player_code === 'string' ? row.player_code : null,
    })
  }
  return rows
}

export async function decideGuardianLink(linkId: string, approve: boolean): Promise<string | null> {
  if (!supabase) return 'Supabase is not configured.'
  const { error } = await supabase.rpc('decide_guardian_link', { p_link_id: linkId, p_approve: approve })
  return error ? guardianError(error.message) : null
}

export async function unlinkGuardian(linkId: string): Promise<string | null> {
  if (!supabase) return 'Supabase is not configured.'
  const { error } = await supabase.rpc('unlink_guardian', { p_link_id: linkId })
  return error ? guardianError(error.message) : null
}

export async function staffLinkGuardian(input: {
  guardianId: string
  playerId: string
  relationship: LinkRelationship
  removePlayer: boolean
}): Promise<string | null> {
  if (!supabase) return 'Supabase is not configured.'
  const { error } = await supabase.rpc('staff_link_guardian', {
    p_guardian_id: input.guardianId,
    p_player_id: input.playerId,
    p_relationship: input.relationship,
    p_remove_player: input.removePlayer,
  })
  return error ? guardianError(error.message) : null
}

export async function searchMembersForGuardian(query: string): Promise<{ rows: MemberHit[]; error: string | null }> {
  if (!supabase) return { rows: [], error: 'Supabase is not configured.' }
  const { data, error } = await supabase.rpc('search_members_for_guardian', { p_query: query })
  if (error) {
    if (guardianSchemaMissing(error.message)) return { rows: [], error: null }
    return { rows: [], error: guardianError(error.message) }
  }
  if (!Array.isArray(data)) return { rows: [], error: null }
  const rows: MemberHit[] = []
  for (const item of data) {
    const row = asRecord(item)
    if (!row || typeof row.id !== 'string') continue
    const fullName = typeof row.full_name === 'string' ? row.full_name.trim() : ''
    if (!fullName) continue
    rows.push({
      id: row.id,
      fullName,
      email: typeof row.email === 'string' ? row.email : null,
      role: typeof row.role === 'string' ? row.role : 'player',
      isPlayer: row.is_player !== false,
      isGuardian: row.is_guardian === true,
    })
  }
  return { rows, error: null }
}

export async function createManagedPlayer(input: {
  fullName: string
  teamIds: string[]
}): Promise<{ id: string | null; playerCode: string | null; error: string | null }> {
  if (!supabase) return { id: null, playerCode: null, error: 'Supabase is not configured.' }
  const { data, error } = await supabase.rpc('create_managed_player', {
    p_full_name: input.fullName,
    p_team_ids: input.teamIds,
  })
  if (error) return { id: null, playerCode: null, error: guardianError(error.message) }
  const row = Array.isArray(data) ? asRecord(data[0]) : asRecord(data)
  if (!row || typeof row.id !== 'string') {
    return { id: null, playerCode: null, error: 'The player was saved but could not be read back.' }
  }
  return {
    id: row.id,
    playerCode: typeof row.player_code === 'string' ? row.player_code : null,
    error: null,
  }
}
