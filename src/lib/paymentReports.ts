import { formatCents, parseDollarsToCents } from './money.ts'
import {
  chargeGroupHeading,
  compareLedgerExpenses,
  ledgerDateLabel,
  ledgerGameLabel,
  type ChargeGroup,
  type LedgerExpense,
  type LedgerLine,
} from './sheetLedger.ts'

export const PAYMENT_METHODS = ['zelle', 'venmo', 'cash', 'other'] as const

export type PaymentMethod = (typeof PAYMENT_METHODS)[number]

export const REPORT_STATUSES = ['reported', 'confirmed', 'rejected'] as const

export type ReportStatus = (typeof REPORT_STATUSES)[number]

export const CHASE_STATEMENT_ACCOUNT = 'Chase TOTAL CHECKING ending 2287'

export const PAYMENT_REPORTS_MIGRATION = 'supabase/migrations/20261205044500_dues_payment_reports.sql'

export type PaymentCover = {
  kind: 'club_fee' | 'umpiring' | 'game'
  label: string
  sheetRow: number | null
  gameDate: string | null
}

export type CoverChoice = PaymentCover & { key: string }

export type PaymentReport = {
  id: string
  profileId: string
  amount: number
  paidOn: string
  method: PaymentMethod
  reference: string | null
  note: string | null
  memo: string | null
  covers: PaymentCover[]
  status: ReportStatus
  rejectionReason: string | null
  reviewedBy: string | null
  reviewedAt: string | null
  createdAt: string
  updatedAt: string
}

export type PaymentReportDraft = {
  amount: number
  paidOn: string
  method: PaymentMethod
  reference: string | null
  note: string | null
  memo: string | null
  covers: PaymentCover[]
}

export type ReportStatusFilter = 'all' | ReportStatus

export function isPaymentMethod(value: unknown): value is PaymentMethod {
  return value === 'zelle' || value === 'venmo' || value === 'cash' || value === 'other'
}

export function isReportStatus(value: unknown): value is ReportStatus {
  return value === 'reported' || value === 'confirmed' || value === 'rejected'
}

export function paymentMethodLabel(method: PaymentMethod): string {
  if (method === 'zelle') return 'Zelle'
  if (method === 'venmo') return 'Venmo'
  if (method === 'cash') return 'Cash'
  return 'Other'
}

/** Player-facing status. Rejected is shown as not found. */
export function reportStatusLabel(status: ReportStatus): string {
  if (status === 'reported') return 'Reported (pending)'
  if (status === 'confirmed') return 'Confirmed'
  return 'Not found'
}

export function reportStatusClass(status: ReportStatus): string {
  if (status === 'confirmed') return 'tag tag-navy'
  if (status === 'reported') return 'tag tag-gold'
  return 'tag'
}

/**
 * True when the reports table is not on this database yet.
 * The dues page keeps the sheet balance and hides the log form.
 */
export function paymentReportsUnavailable(message: string): boolean {
  const lower = message.toLowerCase()
  if (!lower.includes('dues_payment_report')) return false
  return (
    lower.includes('schema cache') ||
    lower.includes('could not find') ||
    lower.includes('does not exist') ||
    lower.includes('relation')
  )
}

export function paymentReportsUnavailableMessage(staff = true): string {
  if (!staff) {
    return 'Logging a payment in the app is not available yet. Your sheet balance is unchanged.'
  }
  return `Logging a payment is not on the database yet. Apply ${PAYMENT_REPORTS_MIGRATION}, then reload. The sheet balance is unchanged.`
}

/** Sum of reports still waiting. Confirmed and rejected amounts are left out. */
export function reportedPendingCents(rows: Pick<PaymentReport, 'status' | 'amount'>[]): number {
  return rows.reduce((sum, row) => sum + (row.status === 'reported' ? row.amount : 0), 0)
}

/**
 * Annotation beside the official sheet balance.
 * The balance argument is not reduced by the pending amount.
 */
export function balancePendingNote(balanceDueCents: number, pendingCents: number): string | null {
  if (pendingCents <= 0) return null
  return `Balance ${formatCents(balanceDueCents)} · ${formatCents(pendingCents)} reported paid, pending check`
}

export function coverSummary(covers: PaymentCover[]): string {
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

/** Keep a saved line on the edit form when the sheet no longer lists it. */
export function choicesWithSaved(choices: CoverChoice[], covers: PaymentCover[]): CoverChoice[] {
  const extras: CoverChoice[] = []
  for (const cover of covers) {
    const found = choices.some(
      (choice) =>
        choice.kind === cover.kind &&
        choice.sheetRow === cover.sheetRow &&
        choice.label === cover.label &&
        choice.gameDate === cover.gameDate,
    )
    if (found) continue
    extras.push({
      ...cover,
      key: `saved:${cover.kind}:${cover.sheetRow ?? ''}:${cover.gameDate ?? ''}:${cover.label}`,
    })
  }
  return [...choices, ...extras]
}

export function selectedCoverKeys(covers: PaymentCover[], choices: CoverChoice[]): string[] {
  const keys: string[] = []
  for (const cover of covers) {
    const match = choices.find(
      (choice) =>
        choice.kind === cover.kind &&
        choice.sheetRow === cover.sheetRow &&
        choice.label === cover.label &&
        choice.gameDate === cover.gameDate,
    )
    if (match && !keys.includes(match.key)) keys.push(match.key)
  }
  return keys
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

export function validatePaymentReportDraft(
  input: {
    amount: string
    paidOn: string
    method: string
    reference: string
    note: string
    memo: string
    selectedKeys: string[]
    choices: CoverChoice[]
    today: string
  },
): { ok: true; draft: PaymentReportDraft } | { ok: false; error: string } {
  const amount = parseDollarsToCents(input.amount)
  if (amount === null) return { ok: false, error: 'Enter an amount greater than zero, like 40 or 12.50.' }
  if (!isCivilDate(input.paidOn)) return { ok: false, error: 'Choose the date you paid.' }
  if (input.today && input.paidOn > input.today) return { ok: false, error: 'Date paid cannot be in the future.' }
  if (input.paidOn < '2020-01-01') return { ok: false, error: 'Date paid is too far back.' }
  if (!isPaymentMethod(input.method)) return { ok: false, error: 'Choose Zelle, Venmo, cash, or other.' }
  const reference = input.reference.trim()
  if (reference.length > 80) return { ok: false, error: 'Keep the confirmation number under 80 characters.' }
  const note = input.note.trim()
  if (note.length > 500) return { ok: false, error: 'Keep the note under 500 characters.' }
  const memo = input.memo.trim()
  if (memo.length > 80) return { ok: false, error: 'Keep the memo under 80 characters.' }
  const covers: PaymentCover[] = []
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
  if (covers.length > 40) return { ok: false, error: 'Choose fewer lines for this payment.' }
  return {
    ok: true,
    draft: {
      amount,
      paidOn: input.paidOn,
      method: input.method,
      reference: reference.length > 0 ? reference : null,
      note: note.length > 0 ? note : null,
      memo: memo.length > 0 ? memo : null,
      covers,
    },
  }
}

export function comparePaymentReports(
  left: Pick<PaymentReport, 'paidOn' | 'createdAt' | 'id'>,
  right: Pick<PaymentReport, 'paidOn' | 'createdAt' | 'id'>,
): number {
  if (left.paidOn !== right.paidOn) return left.paidOn < right.paidOn ? 1 : -1
  if (left.createdAt !== right.createdAt) return left.createdAt < right.createdAt ? 1 : -1
  if (left.id < right.id) return -1
  if (left.id > right.id) return 1
  return 0
}

export function filterPaymentReports<T extends Pick<PaymentReport, 'status' | 'paidOn'>>(
  rows: T[],
  filter: { status: ReportStatusFilter; from: string; to: string },
): T[] {
  const from = isCivilDate(filter.from) ? filter.from : ''
  const to = isCivilDate(filter.to) ? filter.to : ''
  return rows.filter((row) => {
    if (filter.status !== 'all' && row.status !== filter.status) return false
    if (from && row.paidOn < from) return false
    if (to && row.paidOn > to) return false
    return true
  })
}

function csvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value
  if (/[",\n\r]/.test(safe)) return `"${safe.replaceAll('"', '""')}"`
  return safe
}

/** Chase comparison file. Amounts are dollars with two decimals, not the sheet balance. */
export function paymentReportCsv(rows: Array<PaymentReport & { playerName: string }>): string {
  const header = [
    'Player',
    'Amount',
    'Date paid',
    'Method',
    'Reference',
    'Memo',
    'Status',
    'Note',
    'Covers',
    'Rejection reason',
    'Statement account',
  ]
  const lines = [header.map(csvCell).join(',')]
  for (const row of rows) {
    lines.push(
      [
        row.playerName,
        (row.amount / 100).toFixed(2),
        row.paidOn,
        paymentMethodLabel(row.method),
        row.reference ?? '',
        row.memo ?? '',
        reportStatusLabel(row.status),
        row.note ?? '',
        coverSummary(row.covers),
        row.rejectionReason ?? '',
        CHASE_STATEMENT_ACCOUNT,
      ]
        .map(csvCell)
        .join(','),
    )
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`
}

function parseCover(value: unknown): PaymentCover | null {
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

function parseCovers(value: unknown): PaymentCover[] {
  if (!Array.isArray(value)) return []
  const covers: PaymentCover[] = []
  for (const item of value) {
    const cover = parseCover(item)
    if (cover) covers.push(cover)
  }
  return covers
}

export function parsePaymentReports(value: unknown): PaymentReport[] {
  if (!Array.isArray(value)) return []
  const rows: PaymentReport[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const amount = typeof row.amount === 'number' ? row.amount : Number(row.amount)
    if (
      typeof row.id !== 'string' ||
      typeof row.profile_id !== 'string' ||
      !Number.isInteger(amount) ||
      amount <= 0 ||
      typeof row.paid_on !== 'string' ||
      !isPaymentMethod(row.method) ||
      !isReportStatus(row.status) ||
      typeof row.created_at !== 'string' ||
      typeof row.updated_at !== 'string'
    ) {
      continue
    }
    rows.push({
      id: row.id,
      profileId: row.profile_id,
      amount,
      paidOn: row.paid_on.slice(0, 10),
      method: row.method,
      reference: typeof row.reference === 'string' ? row.reference : null,
      note: typeof row.note === 'string' ? row.note : null,
      memo: typeof row.memo === 'string' ? row.memo : null,
      covers: parseCovers(row.covers),
      status: row.status,
      rejectionReason: typeof row.rejection_reason === 'string' ? row.rejection_reason : null,
      reviewedBy: typeof row.reviewed_by === 'string' ? row.reviewed_by : null,
      reviewedAt: typeof row.reviewed_at === 'string' ? row.reviewed_at : null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })
  }
  return rows
}
