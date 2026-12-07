import { visibleText } from './richText.ts'

export const GUARDIAN_MIGRATION = 'supabase/migrations/20261205190000_guardian_links.sql'

/** A player login plus approved parents, or two parents on a managed profile. */
export const MAX_PEOPLE_PER_PLAYER = 2

export const VIEWING_STORAGE_KEY = 'cheetahs.viewing-player'

export type AccountKind = 'player' | 'parent' | 'member'

export type LinkRelationship = 'parent' | 'guardian'

export type LinkStatus = 'pending' | 'approved' | 'rejected'

export type ChosenPlayer = {
  id: string
  fullName: string
  teamNames: string[]
}

export function isAccountKind(value: unknown): value is AccountKind {
  return value === 'player' || value === 'parent' || value === 'member'
}

export function isLinkRelationship(value: unknown): value is LinkRelationship {
  return value === 'parent' || value === 'guardian'
}

export function isLinkStatus(value: unknown): value is LinkStatus {
  return value === 'pending' || value === 'approved' || value === 'rejected'
}

export function relationshipLabel(value: LinkRelationship): string {
  return value === 'guardian' ? 'Guardian' : 'Parent'
}

export function linkStatusLabel(value: LinkStatus): string {
  if (value === 'approved') return 'Approved'
  if (value === 'rejected') return 'Declined'
  return 'Pending approval'
}

/** The database functions are not there until the guardian migration is applied. */
export function guardianSchemaMissing(message: string): boolean {
  const lower = message.toLowerCase()
  const names =
    lower.includes('guardian') ||
    lower.includes('can_act_for') ||
    lower.includes('player_code') ||
    lower.includes('is_player') ||
    lower.includes('is_guardian') ||
    lower.includes('search_players') ||
    lower.includes('poll_answers') ||
    lower.includes('managed')
  if (!names) return false
  return (
    lower.includes('schema cache') ||
    lower.includes('could not find') ||
    lower.includes('does not exist') ||
    lower.includes('42703') ||
    lower.includes('pgrst') ||
    lower.includes('relation') ||
    lower.includes('function')
  )
}

export function guardianUnavailableMessage(): string {
  return `Parent accounts are not on the database yet. Apply ${GUARDIAN_MIGRATION}, then reload. Signing up as a player still works.`
}

export function normalizePlayerCode(value: string): string | null {
  const code = value.toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) return null
  return code
}

export function isClubLoginName(name: string | null | undefined): boolean {
  return (name ?? '').trim().replace(/\s+/g, ' ').toLowerCase() === 'cheetahs club'
}

/**
 * People who can open the app for one player.
 * A login counts. A managed profile does not. Approved guardians count.
 */
export function peopleUsingApp(input: {
  managed: boolean
  isPlayer: boolean
  approvedGuardians: number
}): number {
  const login = !input.managed && input.isPlayer ? 1 : 0
  const guardians = Math.max(0, input.approvedGuardians)
  return login + guardians
}

export function canAddApprovedGuardian(input: {
  managed: boolean
  isPlayer: boolean
  approvedGuardians: number
}): boolean {
  return peopleUsingApp(input) < MAX_PEOPLE_PER_PLAYER
}

/** Parent-only accounts are not listed for a playing XI or a side. */
export function countsAsPlayer(person: { fullName?: string | null; isPlayer?: boolean }): boolean {
  if (person.isPlayer === false) return false
  if (isClubLoginName(person.fullName)) return false
  return true
}

/** Parent-only and managed profiles are not added to Splitwise as players. */
export function shouldSkipSplitwise(account: { isPlayer?: boolean; managed?: boolean }): boolean {
  return account.isPlayer === false || account.managed === true
}

export function parentOnlyAccount(profile: { is_player?: boolean; is_guardian?: boolean; is_supporter?: boolean } | null | undefined): boolean {
  if (profile?.is_supporter === true) return false
  return profile?.is_player === false && profile?.is_guardian !== false
}

/** Approved club member: not a player, not a parent, club-wide read only. */
export function supporterAccount(
  profile: { is_player?: boolean; is_supporter?: boolean } | null | undefined,
): boolean {
  return profile?.is_supporter === true && profile?.is_player !== true
}

/** Child-side filters apply until someone chooses the whole-club view. */
export function showingOneSide(input: { viewingChild: boolean; clubWide?: boolean }): boolean {
  return input.viewingChild && input.clubWide !== true
}

export function showsStaffTools(
  role: string | null | undefined,
  profile: { is_player?: boolean } | null | undefined,
): boolean {
  if (role !== 'admin' && role !== 'captain') return false
  if (role === 'captain' && profile?.is_player === false) return false
  return true
}

function wordIn(text: string, word: string): boolean {
  const needle = word.trim().toLowerCase()
  if (needle.length < 3) return false
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:[^a-z0-9]|$)`, 'i').test(text)
}

/** Playing XI notes name the side. A parent sees notes that name the child's side. */
export function announcementMatchesTeams(
  title: string,
  body: string,
  teams: readonly { name: string; slug: string }[],
): boolean {
  if (teams.length === 0) return false
  const text = `${visibleText(title)}\n${visibleText(body)}`.toLowerCase()
  return teams.some((team) => {
    const name = team.name.trim().toLowerCase()
    if (name.length >= 3 && text.includes(name)) return true
    return wordIn(text, team.slug)
  })
}

/**
 * League games for the child's sides, plus club-wide Wednesday practice.
 * Another side's games stay hidden.
 */
export function eventForChildTeams(
  event: { team_id: string | null; event_type: string },
  teamIds: readonly string[],
): boolean {
  if (event.team_id && teamIds.includes(event.team_id)) return true
  return event.event_type === 'practice' && event.team_id === null
}

export function chooseViewingId(input: {
  storedId: string | null
  selfId: string | null
  selfIsPlayer: boolean
  wardIds: readonly string[]
}): string | null {
  if (input.storedId && input.storedId !== 'self' && input.wardIds.includes(input.storedId)) {
    return input.storedId
  }
  if (input.storedId === 'self' && input.selfIsPlayer && input.selfId) return input.selfId
  if (input.selfIsPlayer && input.selfId) return input.selfId
  return input.wardIds[0] ?? null
}

export function guardianError(message: string): string {
  if (guardianSchemaMissing(message)) return guardianUnavailableMessage()
  const lower = message.toLowerCase()
  if (lower.includes('at most two people')) {
    return 'That player already has two people using the app. Approve a link only after another one is removed.'
  }
  if (lower.includes('not a player') || lower.includes('choose a player')) {
    return 'Choose a player. The Cheetahs Club login is not a player.'
  }
  if (lower.includes('own parent') || lower.includes('their own parent')) {
    return 'A player cannot be linked as their own parent.'
  }
  if (lower.includes('cannot be captains') || lower.includes('stays on the player list')) {
    return 'Captains and admins stay on the player list. Change the club role before removing the player flag.'
  }
  if (lower.includes('not on a playing side')) {
    return 'A parent-only account is not added to a side.'
  }
  if (lower.includes('own sides') || lower.includes('their own sides')) {
    return 'You can only do this for a player on a side you captain.'
  }
  if (lower.includes('already decided')) return 'That link was already decided.'
  if (lower.includes('link not found')) return 'That link is no longer on the list.'
  if (lower.includes('your own link')) return 'You cannot decide your own link.'
  if (lower.includes('choose a member')) return 'Choose a member who can sign in.'
  if (lower.includes('enter the player name')) return 'Enter the player’s name.'
  if (lower.includes('club login')) return 'That name is the club login, not a player.'
  if (lower.includes('not your dues') || lower.includes('not charged')) {
    return 'Dues stay on the player. A parent marks them from the child’s view.'
  }
  if (lower.includes('not your vote') || lower.includes('votes are cast')) {
    return 'That vote is cast for the player. Pick the child in the header first.'
  }
  if (
    lower.includes('row-level security') ||
    lower.includes('permission denied') ||
    lower.includes('staff role required') ||
    lower.includes('not allowed')
  ) {
    return 'That change was not allowed.'
  }
  return message
}
