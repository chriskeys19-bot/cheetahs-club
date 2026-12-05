import { formatDateOnly, pacificDateInput } from './format.ts'
import {
  chargeGroupHeading,
  compareLedgerExpenses,
  ledgerDateLabel,
  ledgerGameLabel,
  type ChargeGroup,
  type LedgerExpense,
  type LedgerLine,
} from './sheetLedger.ts'

export const RESPONSE_KINDS = ['paid', 'clarification'] as const

export type ResponseKind = (typeof RESPONSE_KINDS)[number]

export const RESPONSE_STATUSES = ['open', 'verified', 'not_found', 'resolved'] as const

export type ResponseStatus = (typeof RESPONSE_STATUSES)[number]

export const CHASE_STATEMENT_ACCOUNT = 'Chase TOTAL CHECKING ending 2287'

export const DUES_RESPONSES_MIGRATION = 'supabase/migrations/20261205060000_dues_player_responses.sql'

export const DUES_OPEN_CLARIFICATIONS = 'dues_open_clarifications'

export type ResponseCover = {
  kind: 'club_fee' | 'umpiring' | 'game'
  label: string
  sheetRow: number | null
  gameDate: string | null
}

export type CoverChoice = ResponseCover & { key: string }

export type PlayerResponse = {
  id: string
  profileId: string
  kind: ResponseKind
  status: ResponseStatus
  balanceCents: number
  note: string | null
  reply: string | null
  covers: ResponseCover[]
  createdAt: string
  updatedAt: string
  reviewedBy: string | null
  reviewedAt: string | null
  actedBy?: string | null
  actorName?: string | null
}

export type ResponseDraft = {
  kind: ResponseKind
  balanceCents: number
  note: string | null
  covers: ResponseCover[]
}

export type ResponseListFilter = 'clarification' | 'paid' | 'resolved'

export function isResponseKind(value: unknown): value is ResponseKind {
  return value === 'paid' || value === 'clarification'
}

export function isResponseStatus(value: unknown): value is ResponseStatus {
  return value === 'open' || value === 'verified' || value === 'not_found' || value === 'resolved'
}

export function responseKindLabel(kind: ResponseKind): string {
  return kind === 'paid' ? 'Paid' : 'Need clarification'
}

export function responseStatusLabel(status: ResponseStatus): string {
  if (status === 'open') return 'Open'
  if (status === 'verified') return 'Verified'
  if (status === 'not_found') return 'Not found'
  return 'Resolved'
}

export function responseStatusClass(status: ResponseStatus): string {
  if (status === 'verified' || status === 'resolved') return 'tag tag-navy'
  if (status === 'open') return 'tag tag-gold'
  return 'tag'
}

export function duesResponsesUnavailable(message: string): boolean {
  const lower = message.toLowerCase()
  if (!lower.includes('dues_player_response') && !lower.includes('dues_open_clarification')) return false
  return (
    lower.includes('schema cache') ||
    lower.includes('could not find') ||
    lower.includes('does not exist') ||
    lower.includes('relation')
  )
}

export function duesResponsesUnavailableMessage(staff = true): string {
  if (!staff) return 'Paid and Need clarification are not available yet. Your sheet balance is unchanged.'
  return `Dues responses are not on the database yet. Apply ${DUES_RESPONSES_MIGRATION}, then reload. The sheet balance is unchanged.`
}

function markedDate(iso: string): Date | null {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : date
}

function markedOn(iso: string): string {
  const date = markedDate(iso)
  if (!date) return iso
  return formatDateOnly(pacificDateInput(date))
}

function markedIsoDate(iso: string): string {
  const date = markedDate(iso)
  if (!date) return iso
  return pacificDateInput(date)
}

/** Shown beside the sheet balance. The balance itself is not reduced. */
export function paidWaitingText(iso: string): string {
  return `You marked this as paid on ${markedOn(iso)}, awaiting treasurer check`
}

export function clarificationWaitingText(iso: string): string {
  return `Clarification requested on ${markedOn(iso)}`
}

export function reviewedOutcomeText(row: PlayerResponse): string | null {
  const when = row.reviewedAt ? markedOn(row.reviewedAt) : markedOn(row.updatedAt)
  if (row.status === 'verified') return `The treasurer verified this on ${when}. The sheet balance is unchanged until the club sheet shows the deposit.`
  if (row.status === 'not_found') {
    return row.reply ? `Not found: ${row.reply}` : `The treasurer did not find this payment (${when}).`
  }
  if (row.status === 'resolved') {
    return row.reply ? row.reply : `The treasurer marked this clarification resolved on ${when}.`
  }
  return null
}

export function openResponse(rows: PlayerResponse[]): PlayerResponse | null {
  return rows.find((row) => row.status === 'open') ?? null
}

export function latestReviewed(rows: PlayerResponse[]): PlayerResponse | null {
  const closed = rows.filter((row) => row.status !== 'open').slice().sort(comparePlayerResponses)
  return closed[0] ?? null
}

export function openClarificationCount(rows: Pick<PlayerResponse, 'kind' | 'status'>[]): number {
  return rows.reduce((sum, row) => sum + (row.kind === 'clarification' && row.status === 'open' ? 1 : 0), 0)
}

export function coverSummary(covers: ResponseCover[]): string {
  return covers
    .map((cover) => cover.label.trim())
    .filter((label) => label.length > 0)
    .join(' · ')
}

export function coverChoices(
  ledger: { lines: LedgerLine[]; groups: ChargeGroup[] } | null,
  expenses: LedgerExpense[],
): CoverChoice[] {
  const choices: CoverChoice[] = []
  for (const line of ledger?.lines ?? []) {
    if (line.kind === 'membership') {
      choices.push({ key: 'club_fee', kind: 'club_fee', label: 'Club fee', sheetRow: null, gameDate: null })
    } else if (line.kind === 'umpiring') {
      choices.push({ key: 'umpiring', kind: 'umpiring', label: 'Umpiring fee', sheetRow: null, gameDate: null })
    }
  }
  if (expenses.length > 0) {
    for (const row of [...expenses].sort(compareLedgerExpenses)) {
      const parts = [ledgerDateLabel(row.gameDate), row.team?.trim() ?? '', ledgerGameLabel(row.gameNo, row.ground)].filter(
        (part) => part.length > 0,
      )
      choices.push({
        key: `game:${row.sheetRow}`,
        kind: 'game',
        label: parts.join(' · ') || 'Game dues',
        sheetRow: row.sheetRow,
        gameDate: row.gameDate,
      })
    }
    return choices
  }
  for (const group of ledger?.groups ?? []) {
    const sheetRow = group.lines.find((line) => line.sheetRow != null)?.sheetRow ?? null
    choices.push({
      key: `game:${group.key}`,
      kind: 'game',
      label: chargeGroupHeading(group),
      sheetRow,
      gameDate: group.chargeDate,
    })
  }
  return choices
}

export function validateClarification(input: {
  note: string
  selectedKeys: string[]
  choices: CoverChoice[]
}): { ok: true; note: string | null; covers: ResponseCover[] } | { ok: false; error: string } {
  const note = input.note.trim()
  if (note.length > 500) return { ok: false, error: 'Keep the note under 500 characters.' }
  const covers: ResponseCover[] = []
  for (const key of input.selectedKeys) {
    const choice = input.choices.find((item) => item.key === key)
    if (!choice) continue
    covers.push({
      kind: choice.kind,
      label: choice.label,
      sheetRow: choice.sheetRow,
      gameDate: choice.gameDate,
    })
  }
  if (covers.length > 40) return { ok: false, error: 'Choose fewer lines.' }
  return { ok: true, note: note.length > 0 ? note : null, covers }
}

export function comparePlayerResponses(
  left: Pick<PlayerResponse, 'createdAt' | 'id'>,
  right: Pick<PlayerResponse, 'createdAt' | 'id'>,
): number {
  if (left.createdAt !== right.createdAt) return left.createdAt < right.createdAt ? 1 : -1
  if (left.id < right.id) return -1
  if (left.id > right.id) return 1
  return 0
}

export function filterPlayerResponses<T extends Pick<PlayerResponse, 'kind' | 'status'>>(
  rows: T[],
  filter: ResponseListFilter,
): T[] {
  if (filter === 'clarification') return rows.filter((row) => row.kind === 'clarification' && row.status === 'open')
  if (filter === 'paid') return rows.filter((row) => row.kind === 'paid' && row.status === 'open')
  return rows.filter((row) => row.status !== 'open')
}

function csvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value
  if (/[",\n\r]/.test(safe)) return `"${safe.replaceAll('"', '""')}"`
  return safe
}

export function duesResponseCsv(rows: Array<PlayerResponse & { playerName: string }>): string {
  const header = ['Player', 'Response', 'Balance snapshot', 'Date', 'Note', 'Status', 'Reply', 'Statement account']
  const lines = [header.map(csvCell).join(',')]
  for (const row of rows) {
    const signed = row.balanceCents < 0 ? '-' : ''
    const abs = Math.abs(row.balanceCents)
    const amount = `${signed}${(abs / 100).toFixed(2)}`
    lines.push(
      [
        row.playerName,
        responseKindLabel(row.kind),
        amount,
        markedIsoDate(row.createdAt),
        row.note ?? '',
        responseStatusLabel(row.status),
        row.reply ?? '',
        CHASE_STATEMENT_ACCOUNT,
      ]
        .map(csvCell)
        .join(','),
    )
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`
}

function isCivilDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const utc = new Date(Date.UTC(year, month - 1, day))
  return utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day
}

function parseCover(value: unknown): ResponseCover | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  const kind = row.kind
  if (kind !== 'club_fee' && kind !== 'umpiring' && kind !== 'game') return null
  if (typeof row.label !== 'string') return null
  const label = row.label.trim()
  if (label.length < 1 || label.length > 160) return null
  let sheetRow: number | null = null
  if (typeof row.sheet_row === 'number' && Number.isInteger(row.sheet_row) && row.sheet_row >= 0 && row.sheet_row <= 100000) {
    sheetRow = row.sheet_row
  } else if (row.sheet_row != null) {
    return null
  }
  let gameDate: string | null = null
  if (typeof row.game_date === 'string' && row.game_date.length > 0) {
    if (!isCivilDate(row.game_date)) return null
    gameDate = row.game_date
  } else if (row.game_date != null) {
    return null
  }
  return { kind, label, sheetRow, gameDate }
}

export function parsePlayerResponses(value: unknown): PlayerResponse[] {
  if (!Array.isArray(value)) return []
  const rows: PlayerResponse[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const balance = typeof row.balance_cents === 'number' ? row.balance_cents : Number(row.balance_cents)
    if (
      typeof row.id !== 'string' ||
      typeof row.profile_id !== 'string' ||
      !Number.isInteger(balance) ||
      !isResponseKind(row.kind) ||
      !isResponseStatus(row.status) ||
      typeof row.created_at !== 'string' ||
      typeof row.updated_at !== 'string'
    ) {
      continue
    }
    const covers: ResponseCover[] = []
    if (Array.isArray(row.covers)) {
      for (const cover of row.covers) {
        const parsed = parseCover(cover)
        if (parsed) covers.push(parsed)
      }
    }
    rows.push({
      id: row.id,
      profileId: row.profile_id,
      kind: row.kind,
      status: row.status,
      balanceCents: balance,
      note: typeof row.note === 'string' ? row.note : null,
      reply: typeof row.reply === 'string' ? row.reply : null,
      covers,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      reviewedBy: typeof row.reviewed_by === 'string' ? row.reviewed_by : null,
      reviewedAt: typeof row.reviewed_at === 'string' ? row.reviewed_at : null,
      actedBy: typeof row.acted_by === 'string' ? row.acted_by : null,
      actorName: null,
    })
  }
  return rows
}
