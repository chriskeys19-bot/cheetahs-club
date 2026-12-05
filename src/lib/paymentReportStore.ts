import { actionError } from './errors.ts'
import {
  paymentReportsUnavailable,
  paymentReportsUnavailableMessage,
  parsePaymentReports,
  type PaymentReport,
  type PaymentReportDraft,
} from './paymentReports.ts'
import { supabase } from './supabase.ts'

const reportColumns =
  'id, profile_id, amount, paid_on, method, reference, note, memo, covers, status, rejection_reason, reviewed_by, reviewed_at, created_at, updated_at'

export type PaymentReportLoad = {
  reports: PaymentReport[]
  unavailable: boolean
  error: string | null
}

function reportError(message: string): string {
  if (paymentReportsUnavailable(message)) return paymentReportsUnavailableMessage()
  const lower = message.toLowerCase()
  if (lower.includes('amount must be positive') || lower.includes('amount_positive')) {
    return 'Enter an amount greater than zero.'
  }
  if (lower.includes('paid_on is in the future')) return 'Date paid cannot be in the future.'
  if (lower.includes('paid_on is too far back')) return 'Date paid is too far back.'
  if (lower.includes('unknown payment method')) return 'Choose Zelle, Venmo, cash, or other.'
  if (lower.includes('rejection reason required')) return 'Add a reason for why the deposit was not found.'
  if (lower.includes('too long') || lower.includes('_length')) return 'Shorten one of the text fields and try again.'
  if (lower.includes('only a reported payment') || lower.includes('no longer waiting')) {
    return 'That payment is no longer waiting, so it cannot be changed.'
  }
  if (lower.includes('not your payment')) return 'You can only change your own payment reports.'
  if (
    lower.includes('row-level security') ||
    lower.includes('permission denied') ||
    lower.includes('not allowed')
  ) {
    return 'That payment change was not allowed.'
  }
  if (lower.includes('cover')) return 'Those covered lines could not be saved.'
  return actionError(message)
}

function emptyLoad(error: string | null, unavailable = false): PaymentReportLoad {
  return { reports: [], unavailable, error }
}

export async function loadPaymentReports(profileId: string | null): Promise<PaymentReportLoad> {
  if (!supabase) return emptyLoad('Supabase is not configured.')
  let query = supabase.from('dues_payment_reports').select(reportColumns).order('paid_on', { ascending: false }).limit(1000)
  if (profileId) query = query.eq('profile_id', profileId)
  const { data, error } = await query
  if (error) {
    if (paymentReportsUnavailable(error.message)) return emptyLoad(null, true)
    return emptyLoad(reportError(error.message))
  }
  return { reports: parsePaymentReports(data), unavailable: false, error: null }
}

function coverPayload(draft: PaymentReportDraft) {
  return draft.covers.map((cover) => ({
    kind: cover.kind,
    label: cover.label,
    sheet_row: cover.sheetRow,
    game_date: cover.gameDate,
  }))
}

function draftPayload(draft: PaymentReportDraft) {
  return {
    amount: draft.amount,
    paid_on: draft.paidOn,
    method: draft.method,
    reference: draft.reference,
    note: draft.note,
    memo: draft.memo,
    covers: coverPayload(draft),
  }
}

async function changed(
  result: { data: unknown; error: { message: string } | null },
  emptyMessage: string,
): Promise<string | null> {
  if (result.error) return reportError(result.error.message)
  if (!Array.isArray(result.data) || result.data.length === 0) return emptyMessage
  return null
}

export async function savePaymentReport(draft: PaymentReportDraft, id: string | null): Promise<string | null> {
  if (!supabase) return 'Supabase is not configured.'
  const payload = draftPayload(draft)
  const query = id
    ? supabase.from('dues_payment_reports').update(payload).eq('id', id).eq('status', 'reported')
    : supabase.from('dues_payment_reports').insert(payload)
  const { data, error } = await query.select('id')
  return changed(
    { data, error },
    id ? 'That payment is no longer waiting, so it cannot be changed.' : 'That payment could not be saved.',
  )
}

export async function deletePaymentReport(id: string): Promise<string | null> {
  if (!supabase) return 'Supabase is not configured.'
  const { data, error } = await supabase
    .from('dues_payment_reports')
    .delete()
    .eq('id', id)
    .eq('status', 'reported')
    .select('id')
  return changed({ data, error }, 'That payment is no longer waiting, so it cannot be changed.')
}

/** Marks the Chase check. Does not write a sheet receipt or a dues_payments row. */
export async function confirmPaymentReport(id: string): Promise<string | null> {
  if (!supabase) return 'Supabase is not configured.'
  const { data, error } = await supabase
    .from('dues_payment_reports')
    .update({ status: 'confirmed' })
    .eq('id', id)
    .eq('status', 'reported')
    .select('id')
  return changed({ data, error }, 'That report is no longer waiting.')
}

/** Marks the deposit as not found. Does not change the sheet balance. */
export async function rejectPaymentReport(id: string, reason: string): Promise<string | null> {
  if (!supabase) return 'Supabase is not configured.'
  const rejection = reason.trim()
  if (rejection.length < 1) return 'Add a reason for why the deposit was not found.'
  if (rejection.length > 500) return 'Keep the reason under 500 characters.'
  const { data, error } = await supabase
    .from('dues_payment_reports')
    .update({ status: 'rejected', rejection_reason: rejection })
    .eq('id', id)
    .eq('status', 'reported')
    .select('id')
  return changed({ data, error }, 'That report is no longer waiting.')
}
