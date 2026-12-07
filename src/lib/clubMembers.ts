import { supabase } from './supabase.ts'

export const CLUB_MIGRATION = 'supabase/migrations/20261207195045_club_members.sql'

/** The database function is not there until the club-member migration is applied. */
export async function clubFeaturesReady(): Promise<boolean> {
  if (!supabase) return false
  const { data, error } = await supabase.rpc('club_features_ready')
  if (error) return false
  return data === true
}

export function clubUnavailableMessage(): string {
  return `Club member accounts are not on the database yet. Apply ${CLUB_MIGRATION}, then reload. Signing up as a player still works.`
}

export async function setClubMember(profileId: string, enabled: boolean): Promise<string | null> {
  if (!supabase) return 'Supabase is not configured.'
  const { error } = await supabase.rpc('set_club_member', {
    p_profile_id: profileId,
    p_enabled: enabled,
  })
  if (!error) return null
  const lower = error.message.toLowerCase()
  if (lower.includes('schema cache') || lower.includes('set_club_member') || lower.includes('does not exist')) {
    return clubUnavailableMessage()
  }
  if (lower.includes('stay on the player list') || lower.includes('cannot be captains')) {
    return 'Captains and admins stay players. Change the club role before making them a club member.'
  }
  if (lower.includes('remove parent links')) {
    return 'Remove their parent links first. A club member is not tied to one player.'
  }
  if (lower.includes('managed player')) return 'A player with no login cannot be a club member.'
  if (lower.includes('cannot change your own')) return 'You cannot change your own access.'
  if (lower.includes('not a club member')) return 'That account is not a club member.'
  if (lower.includes('member not found')) return 'That member is no longer on the list.'
  if (lower.includes('admin role required') || lower.includes('permission denied')) {
    return 'Only an admin can change club-member access.'
  }
  return error.message
}
