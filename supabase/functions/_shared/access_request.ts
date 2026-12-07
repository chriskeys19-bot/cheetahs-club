// Pure checks for the public access-request flow. request-access,
// finish-google-signin, and the unit tests all use this file. The database
// RPCs are what actually grant or refuse access.

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type SignupLink = {
  playerId: string | null
  code: string | null
  relationship: 'parent' | 'guardian'
}

export type SignupInput = {
  email: string
  fullName: string
  password: string
  teamIds: string[]
  note: string | null
  accountKind: 'player' | 'parent' | 'member'
  links: SignupLink[]
}

export type SignupChoice = {
  teamIds: string[]
  note: string | null
  fullName: string | null
  accountKind: 'player' | 'parent' | 'member'
  links: SignupLink[]
}

export type ClubMessage = {
  subject: string
  text: string
  html: string
}

function withoutControls(value: string): string {
  let cleaned = ''
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    cleaned += code >= 32 && code !== 127 ? value.charAt(index) : ' '
  }
  return cleaned
}

export function cleanPersonName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = withoutControls(value).trim().replace(/\s+/g, ' ')
  if (name.length < 1 || name.length > 80) return null
  return name
}

export function cleanEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const email = value.trim().toLowerCase()
  if (email.length > 320 || !EMAIL_PATTERN.test(email)) return null
  return email
}

export function passwordProblem(value: unknown): string | null {
  if (typeof value !== 'string' || value.length < 8 || value.length > 72) {
    return 'Use a password of 8 to 72 characters.'
  }
  return null
}

export function cleanNote(value: unknown): { ok: true; note: string | null } | { ok: false; error: string } {
  if (value == null || value === '') return { ok: true, note: null }
  if (typeof value !== 'string') return { ok: false, error: 'The note could not be read.' }
  const note = withoutControls(value).trim().replace(/[ ]{2,}/g, ' ')
  if (!note) return { ok: true, note: null }
  if (note.length > 500) return { ok: false, error: 'Keep the note to 500 characters.' }
  return { ok: true, note }
}

export function cleanTeamIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 8) return null
  return cleanIdList(value)
}

function cleanIdList(value: unknown[]): string[] | null {
  const ids: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') return null
    const id = item.trim().toLowerCase()
    if (!UUID_PATTERN.test(id)) return null
    if (!ids.includes(id)) ids.push(id)
  }
  if (ids.length < 1) return null
  return ids
}

const CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6}$/

export function cleanSignupLinks(value: unknown): SignupLink[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 8) return null
  const links: SignupLink[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') return null
    const row = item as Record<string, unknown>
    const playerId = typeof row.player_id === 'string' && UUID_PATTERN.test(row.player_id.trim()) ? row.player_id.trim().toLowerCase() : null
    const rawCode = typeof row.code === 'string' ? row.code.toUpperCase().replace(/[^A-Z0-9]/g, '') : ''
    const code = CODE_PATTERN.test(rawCode) ? rawCode : null
    if (!playerId && !code) return null
    const relationship = row.relationship === 'guardian' ? 'guardian' : 'parent'
    const key = playerId ?? code
    if (links.some((link) => (link.playerId ?? link.code) === key)) continue
    links.push({ playerId, code, relationship })
  }
  if (links.length < 1) return null
  return links
}

function accountKindOf(value: unknown): 'player' | 'parent' | 'member' | null {
  if (value == null || value === '' || value === 'player') return 'player'
  if (value === 'parent') return 'parent'
  if (value === 'member') return 'member'
  return null
}

export function accountKindFromFlags(flags: {
  isPlayer?: boolean | null
  isGuardian?: boolean | null
  isSupporter?: boolean | null
  note?: string | null
}): 'player' | 'parent' | 'member' {
  if (flags.isSupporter === true) return 'member'
  if (flags.isPlayer === false && flags.isSupporter !== true) return 'parent'
  const note = flags.note ?? ''
  if (flags.isPlayer == null && note.startsWith('Club member')) return 'member'
  if (flags.isPlayer == null && note.startsWith('Parent/guardian')) return 'parent'
  return 'player'
}

export function parseSignupInput(body: unknown): { ok: true; value: SignupInput } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Send JSON.' }
  const record = body as Record<string, unknown>
  const email = cleanEmail(record.email)
  if (!email) return { ok: false, error: 'Enter a valid email address.' }
  const fullName = cleanPersonName(record.full_name)
  if (!fullName) return { ok: false, error: 'Enter your full name.' }
  const passwordError = passwordProblem(record.password)
  if (passwordError || typeof record.password !== 'string') {
    return { ok: false, error: passwordError ?? 'Use a password of 8 to 72 characters.' }
  }
  const note = cleanNote(record.note)
  if (!note.ok) return note
  const accountKind = accountKindOf(record.account_kind)
  if (!accountKind) return { ok: false, error: 'Choose player, parent, or club member.' }
  if (accountKind === 'member') {
    if (Array.isArray(record.team_ids) && record.team_ids.length > 0) {
      return { ok: false, error: 'Club members are not placed on a side.' }
    }
    if (Array.isArray(record.links) && record.links.length > 0) {
      return { ok: false, error: 'A club member is not linked to one player.' }
    }
    return {
      ok: true,
      value: { email, fullName, password: record.password, teamIds: [], note: note.note, accountKind, links: [] },
    }
  }
  if (accountKind === 'parent') {
    const links = cleanSignupLinks(record.links)
    if (!links) return { ok: false, error: 'Choose the player you are signing up for.' }
    const teamIds = Array.isArray(record.team_ids) && record.team_ids.length > 0 ? cleanTeamIds(record.team_ids) : []
    if (teamIds === null) return { ok: false, error: 'Choose at least one side.' }
    return { ok: true, value: { email, fullName, password: record.password, teamIds, note: note.note, accountKind, links } }
  }
  const teamIds = cleanTeamIds(record.team_ids)
  if (!teamIds) return { ok: false, error: 'Choose at least one side.' }
  return { ok: true, value: { email, fullName, password: record.password, teamIds, note: note.note, accountKind, links: [] } }
}

export function parseSignupChoice(value: unknown): { ok: true; value: SignupChoice } | { ok: false; error: string } {
  if (!value || typeof value !== 'object') return { ok: false, error: 'Choose at least one side.' }
  const record = value as Record<string, unknown>
  const note = cleanNote(record.note)
  if (!note.ok) return { ok: false, error: note.error }
  const fullName = record.full_name == null || record.full_name === '' ? null : cleanPersonName(record.full_name)
  if (record.full_name != null && record.full_name !== '' && !fullName) {
    return { ok: false, error: 'Enter your full name.' }
  }
  const accountKind = accountKindOf(record.account_kind)
  if (!accountKind) return { ok: false, error: 'Choose player, parent, or club member.' }
  if (accountKind === 'member') {
    if (Array.isArray(record.team_ids) && record.team_ids.length > 0) {
      return { ok: false, error: 'Club members are not placed on a side.' }
    }
    return { ok: true, value: { teamIds: [], note: note.note, fullName, accountKind, links: [] } }
  }
  if (accountKind === 'parent') {
    const links = cleanSignupLinks(record.links)
    if (!links) return { ok: false, error: 'Choose the player you are signing up for.' }
    const teamIds = Array.isArray(record.team_ids) && record.team_ids.length > 0 ? cleanTeamIds(record.team_ids) : []
    if (teamIds === null) return { ok: false, error: 'Choose at least one side, then try again.' }
    return { ok: true, value: { teamIds, note: note.note, fullName, accountKind, links } }
  }
  const teamIds = cleanTeamIds(record.team_ids)
  if (!teamIds) return { ok: false, error: 'Choose at least one side, then try again.' }
  return { ok: true, value: { teamIds, note: note.note, fullName, accountKind, links: [] } }
}

export function shouldNotifyApprover(input: {
  role: string
  active: boolean
  teamIds: readonly string[]
  requestedTeamIds: readonly string[]
  clubWide?: boolean
}): boolean {
  if (!input.active) return false
  if (input.role === 'admin') return true
  if (input.role !== 'captain') return false
  if (input.clubWide) return true
  return input.teamIds.some((teamId) => input.requestedTeamIds.includes(teamId))
}

export function approverIds(
  staff: readonly { id: string; role: string; active: boolean; teamIds: readonly string[] }[],
  requestedTeamIds: readonly string[],
  clubWide = false,
): string[] {
  const ids: string[] = []
  for (const person of staff) {
    if (!shouldNotifyApprover({ ...person, requestedTeamIds, clubWide })) continue
    if (!ids.includes(person.id)) ids.push(person.id)
  }
  return ids
}

export function defaultTeamId(requestedIds: readonly string[], assignableIds: readonly string[]): string {
  for (const id of requestedIds) {
    if (assignableIds.includes(id)) return id
  }
  return assignableIds[0] ?? ''
}

export function headerSafe(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim()
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function sideList(names: readonly string[]): string {
  const clean = names.map((name) => headerSafe(name)).filter((name) => name.length > 0)
  if (clean.length === 0) return 'a side'
  if (clean.length === 1) return clean[0] ?? 'a side'
  if (clean.length === 2) return `${clean[0]} and ${clean[1]}`
  return `${clean.slice(0, -1).join(', ')}, and ${clean[clean.length - 1]}`
}

function mailShell(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="en">
  <body style="margin:0;background:#F7F4EA;color:#202050;font-family:Georgia,'Times New Roman',serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F7F4EA;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-top:4px solid #D0A050;border-radius:16px;">
            <tr>
              <td style="padding:28px 24px;">
                <p style="margin:0 0 8px;letter-spacing:0.14em;text-transform:uppercase;color:#D0A050;font-weight:700;font-size:12px;font-family:Arial,sans-serif;">Cheetahs Cricket Club</p>
                <h1 style="margin:0 0 12px;color:#202050;font-size:28px;line-height:1.1;">${escapeHtml(title)}</h1>
                ${bodyHtml}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`
}

export function approverMessage(input: {
  requesterName: string
  requesterEmail: string
  teamNames: readonly string[]
  note: string | null
  reviewUrl: string
  fromName: string
  accountKind?: 'player' | 'parent' | 'member'
}): ClubMessage {
  const name = headerSafe(input.requesterName) || 'A new player'
  const email = headerSafe(input.requesterEmail)
  const sides = sideList(input.teamNames)
  const note = input.note ? headerSafe(input.note) : ''
  const reviewUrl = headerSafe(input.reviewUrl)
  const fromName = headerSafe(input.fromName) || 'Cheetahs Cricket Club'
  const subject = 'New Cheetahs access request'
  const noteLine = note ? `Note: ${note}` : 'They did not leave a note.'
  const asked =
    input.accountKind === 'member'
      ? `${name} (${email}) asked to join as a club member.`
      : input.accountKind === 'parent'
        ? `${name} (${email}) asked to join as a parent${input.teamNames.length > 0 ? ` for ${sides}` : ''}.`
        : `${name} (${email}) asked to join ${sides}.`
  const decide =
    input.accountKind === 'member'
      ? 'You can approve club-wide access, or reject it. They are not placed on a side. Nothing is shared with them until you decide.'
      : input.accountKind === 'parent'
        ? 'You can approve them as a parent, or reject it. They are not placed on a side. Nothing is shared with them until you decide.'
        : 'You can approve it onto a side, or reject it. Nothing is shared with them until you decide.'
  const text = [
    'Hello,',
    '',
    asked,
    noteLine,
    '',
    'Review the request:',
    reviewUrl,
    '',
    decide,
    '',
    fromName,
  ].join('\n')
  const html = mailShell(
    'New access request',
    `<p style="margin:0 0 12px;font-size:16px;line-height:1.5;">${escapeHtml(asked)}</p>
                <p style="margin:0 0 18px;font-size:16px;line-height:1.5;">${escapeHtml(noteLine)}</p>
                <p style="margin:0 0 18px;"><a href="${escapeHtml(reviewUrl)}" style="display:inline-block;background:#D0A050;color:#202050;font-weight:700;text-decoration:none;padding:12px 18px;border-radius:999px;font-family:Arial,sans-serif;">Review the request</a></p>
                <p style="margin:0;font-size:14px;line-height:1.5;">${escapeHtml(decide)}</p>
                <p style="margin:18px 0 0;font-size:14px;color:#202050;">${escapeHtml(fromName)}</p>`,
  )
  return { subject, text, html }
}

export function decisionMessage(input: {
  decision: 'approved' | 'rejected'
  requesterName: string
  teamName: string | null
  roleName: string | null
  signInUrl: string
  fromName: string
  accountKind?: 'player' | 'parent' | 'member'
}): ClubMessage {
  const fromName = headerSafe(input.fromName) || 'Cheetahs Cricket Club'
  const signInUrl = headerSafe(input.signInUrl)
  const name = headerSafe(input.requesterName)
  const hello = name ? `Hello ${name},` : 'Hello,'
  if (input.decision === 'rejected') {
    const subject = 'Cheetahs access request'
    const text = [
      hello,
      '',
      'A captain reviewed your request to join Cheetahs Cricket Club and is not able to approve it.',
      'If this was a surprise, reply to this email and a captain can take another look.',
      '',
      fromName,
    ].join('\n')
    const html = mailShell(
      'Request not approved',
      `<p style="margin:0 0 12px;font-size:16px;line-height:1.5;">${escapeHtml(hello)}</p>
                <p style="margin:0 0 12px;font-size:16px;line-height:1.5;">A captain reviewed your request to join Cheetahs Cricket Club and is not able to approve it.</p>
                <p style="margin:0;font-size:16px;line-height:1.5;">If this was a surprise, reply to this email and a captain can take another look.</p>
                <p style="margin:18px 0 0;font-size:14px;color:#202050;">${escapeHtml(fromName)}</p>`,
    )
    return { subject, text, html }
  }

  const teamName = headerSafe(input.teamName ?? '') || 'the club'
  const roleName = headerSafe(input.roleName ?? '') || 'player'
  const subject = "You're in at Cheetahs Cricket Club"
  const granted =
    input.accountKind === 'member'
      ? 'Your request was approved. You can see schedules, results, announcements, and activities for the whole club.'
      : input.accountKind === 'parent'
        ? 'Your request was approved. You can follow your player. You are not placed on a side.'
        : `Your request was approved. You are a ${roleName} with ${teamName}.`
  const text = [
    hello,
    '',
    granted,
    'Sign in to open the clubhouse:',
    signInUrl,
    '',
    fromName,
  ].join('\n')
  const html = mailShell(
    "You're in",
    `<p style="margin:0 0 12px;font-size:16px;line-height:1.5;">${escapeHtml(hello)}</p>
                <p style="margin:0 0 18px;font-size:16px;line-height:1.5;">${escapeHtml(granted)}</p>
                <p style="margin:0 0 18px;"><a href="${escapeHtml(signInUrl)}" style="display:inline-block;background:#D0A050;color:#202050;font-weight:700;text-decoration:none;padding:12px 18px;border-radius:999px;font-family:Arial,sans-serif;">Sign in</a></p>
                <p style="margin:0 0 12px;font-size:14px;line-height:1.5;">Or copy this link:<br /><a href="${escapeHtml(signInUrl)}" style="color:#202050;">${escapeHtml(signInUrl)}</a></p>
                <p style="margin:18px 0 0;font-size:14px;color:#202050;">${escapeHtml(fromName)}</p>`,
  )
  return { subject, text, html }
}
