import { parseSignupInput } from '../_shared/access_request.ts'
import { notifyApprovers } from '../_shared/access_notify.ts'
import { adminClient, json, readBody } from '../_shared/invite.ts'

const HOUR_LIMIT = 30

function safeAuthMessage(message: string, password: string): string {
  if (message.includes(password)) return 'Choose a different password.'
  const lower = message.toLowerCase()
  if (lower.includes('already') || lower.includes('registered') || lower.includes('exists')) {
    return 'That email already has a club account. Sign in to see your request.'
  }
  if (lower.includes('password')) return 'Choose a password of 8 to 72 characters.'
  return 'The account could not be created. Try again in a moment.'
}

function requestIdFrom(value: unknown): { id: string; created: boolean } | null {
  const row = Array.isArray(value) ? value[0] : value
  if (!row || typeof row !== 'object') return null
  const record = row as { id?: unknown; created?: unknown }
  if (typeof record.id !== 'string') return null
  return { id: record.id, created: record.created === true }
}

Deno.serve(async (req: Request) => {
  const body = await readBody(req)
  if (body instanceof Response) return body

  const parsed = parseSignupInput(body)
  if (!parsed.ok) return json(req, 400, { error: parsed.error })

  const admin = adminClient()
  if (!admin) return json(req, 500, { error: 'Signup is not configured.' })

  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const recent = await admin
    .from('access_requests')
    .select('id', { count: 'exact', head: true })
    .gte('created_at', since)
  if (recent.error) {
    const message = recent.error.message.toLowerCase()
    if (message.includes('access_requests') || message.includes('schema cache')) {
      return json(req, 503, { error: 'Access requests are not set up yet. Ask a captain for a join link.' })
    }
  } else if ((recent.count ?? 0) >= HOUR_LIMIT) {
    return json(req, 429, { error: 'Too many requests right now. Try again in a little while.' })
  }

  const created = await admin.auth.admin.createUser({
    email: parsed.value.email,
    password: parsed.value.password,
    email_confirm: true,
    user_metadata: { full_name: parsed.value.fullName },
  })
  if (created.error || !created.data.user) {
    const message = created.error?.message ?? 'The account could not be created.'
    const status = /already|registered|exists/i.test(message) ? 409 : 400
    return json(req, status, { error: safeAuthMessage(message, parsed.value.password) })
  }

  const user = created.data.user
  let teamIds = parsed.value.teamIds
  let note = parsed.value.note
  if (parsed.value.accountKind === 'parent') {
    const registered = await admin.rpc('register_parent_signup', {
      p_user_id: user.id,
      p_links: parsed.value.links.map((link) => ({
        player_id: link.playerId,
        code: link.code,
        relationship: link.relationship,
      })),
    })
    if (registered.error) {
      console.error('parent signup was not saved', registered.error.code ?? 'empty')
      await admin.auth.admin.deleteUser(user.id)
      const message = registered.error.message ?? ''
      if (/schema cache|register_parent_signup|does not exist/i.test(message)) {
        return json(req, 503, {
          error: 'Parent accounts are not available yet. Ask a captain, or sign up as a player.',
        })
      }
      if (/choose a player/i.test(message)) {
        return json(req, 400, { error: 'Choose the player you are signing up for.' })
      }
      return json(req, 500, { error: 'The parent link could not be saved. Try again in a moment.' })
    }
    const body = registered.data as { team_ids?: unknown; player_names?: unknown } | null
    const childTeams = Array.isArray(body?.team_ids)
      ? body.team_ids.filter((id): id is string => typeof id === 'string')
      : []
    const names = Array.isArray(body?.player_names)
      ? body.player_names.filter((name): name is string => typeof name === 'string')
      : []
    teamIds = childTeams
    const prefix = names.length > 0 ? `Parent/guardian of ${names.join(', ')}.` : 'Parent/guardian.'
    note = [prefix, note].filter((part) => part && part.trim()).join(' ').slice(0, 500)
  }
  if (parsed.value.accountKind === 'member') {
    const registered = await admin.rpc('register_supporter_signup', { p_user_id: user.id })
    if (registered.error) {
      console.error('club member signup was not saved', registered.error.code ?? 'empty')
      await admin.auth.admin.deleteUser(user.id)
      const message = registered.error.message ?? ''
      if (/schema cache|register_supporter_signup|does not exist/i.test(message)) {
        return json(req, 503, {
          error: 'Club member accounts are not available yet. Ask a captain, or sign up as a player.',
        })
      }
      return json(req, 500, { error: 'The club member request could not be saved. Try again in a moment.' })
    }
    teamIds = []
    note = ['Club member.', note].filter((part) => part && part.trim()).join(' ').slice(0, 500)
  }
  const recorded = await admin.rpc('create_access_request', {
    p_user_id: user.id,
    p_note: note,
    p_team_ids: teamIds,
  })
  const saved = requestIdFrom(recorded.data)
  if (recorded.error || !saved) {
    console.error('access request was not saved', recorded.error?.code ?? 'empty')
    await admin.auth.admin.deleteUser(user.id)
    const message = recorded.error?.message ?? ''
    if (/choose a side/i.test(message)) return json(req, 400, { error: 'Choose at least one side.' })
    if (/note is too long/i.test(message)) return json(req, 400, { error: 'Keep the note to 500 characters.' })
    if (/schema cache|create_access_request|does not exist/i.test(message)) {
      return json(req, 503, { error: 'Access requests are not set up yet. Ask a captain for a join link.' })
    }
    return json(req, 500, { error: 'The request could not be saved. Try again in a moment.' })
  }

  let mailed = false
  if (saved.created) {
    const notice = await notifyApprovers(admin, saved.id)
    mailed = notice.mailed
  }
  return json(req, 200, { ok: true, mailed })
})
