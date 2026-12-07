export const SIGNUP_PATH = '/signup'

export function signupUrl(origin: string): string {
  const base = origin.trim().replace(/\/+$/, '')
  return `${base}${SIGNUP_PATH}`
}

export function approvalNotice(input: {
  name: string
  teamName: string
  isPlayer?: boolean
  isSupporter?: boolean
  note?: string | null
  emailNote?: string | null
}): string {
  const who = input.name.trim() || 'They'
  const tail = input.emailNote ? ` ${input.emailNote}` : ''
  const note = input.note ?? ''
  const supporter = input.isSupporter === true || (input.isPlayer == null && note.startsWith('Club member'))
  const parent = input.isPlayer === false || (input.isPlayer == null && note.startsWith('Parent/guardian'))
  if (supporter) return `${who} can now see the club.${tail}`
  if (parent) return `${who} can now follow their player. They are not on a side.${tail}`
  return `${who} can now play with ${input.teamName}.${tail}`
}

/** Prefer a side they asked for and this person can assign. */
export function defaultTeamId(requestedIds: readonly string[], assignableIds: readonly string[]): string {
  for (const id of requestedIds) {
    if (assignableIds.includes(id)) return id
  }
  return assignableIds[0] ?? ''
}
