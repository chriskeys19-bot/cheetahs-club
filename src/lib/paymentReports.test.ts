import assert from 'node:assert/strict'
import test from 'node:test'
import { buildPlayerLedger, type SheetAccount, type SheetCharge } from './sheetLedger.ts'
import {
  balancePendingNote,
  coverChoices,
  filterPaymentReports,
  parsePaymentReports,
  paymentReportCsv,
  paymentReportsUnavailable,
  paymentReportsUnavailableMessage,
  reportedPendingCents,
  validatePaymentReportDraft,
  CHASE_STATEMENT_ACCOUNT,
  type PaymentReport,
} from './paymentReports.ts'

const TODAY = '2026-12-05'

function report(patch: Partial<PaymentReport> & Pick<PaymentReport, 'id' | 'status' | 'amount'>): PaymentReport {
  return {
    profileId: '11111111-1111-4111-8111-111111111111',
    paidOn: '2026-12-01',
    method: 'zelle',
    reference: null,
    note: null,
    memo: 'CHW26BEN1114',
    covers: [],
    rejectionReason: null,
    reviewedBy: null,
    reviewedAt: null,
    createdAt: '2026-12-01T20:00:00.000Z',
    updatedAt: '2026-12-01T20:00:00.000Z',
    ...patch,
  }
}

test('pending reports sit beside the sheet balance and do not reduce it', () => {
  const balanceDueCents = -4000
  const rows = [
    report({ id: 'a', status: 'reported', amount: 2500 }),
    report({ id: 'b', status: 'reported', amount: 1500 }),
    report({ id: 'c', status: 'confirmed', amount: 9000, reviewedBy: 'admin', reviewedAt: '2026-12-02T00:00:00.000Z' }),
    report({
      id: 'd',
      status: 'rejected',
      amount: 500,
      rejectionReason: 'No deposit with that memo',
      reviewedBy: 'admin',
      reviewedAt: '2026-12-02T00:00:00.000Z',
    }),
  ]
  const pending = reportedPendingCents(rows)
  assert.equal(pending, 4000)
  assert.equal(balanceDueCents, -4000)
  assert.equal(
    balancePendingNote(balanceDueCents, pending),
    'Balance -$40.00 · $40.00 reported paid, pending check',
  )
  assert.equal(balancePendingNote(balanceDueCents, 0), null)
  assert.equal(balancePendingNote(0, 4000), 'Balance $0.00 · $40.00 reported paid, pending check')
})

test('a missing reports table is quiet and other errors are not', () => {
  assert.equal(
    paymentReportsUnavailable("Could not find the table 'public.dues_payment_reports' in the schema cache"),
    true,
  )
  assert.equal(paymentReportsUnavailable('relation "public.dues_payment_reports" does not exist'), true)
  assert.equal(paymentReportsUnavailable('permission denied for table dues_payment_reports'), false)
  assert.equal(paymentReportsUnavailable('Could not find the table public.dues_payments in the schema cache'), false)
  assert.match(paymentReportsUnavailableMessage(false), /not available yet/)
  assert.match(paymentReportsUnavailableMessage(true), /20261205044500_dues_payment_reports\.sql/)
})

test('draft validation accepts a Zelle payment and rejects a future date', () => {
  const choices = [
    { key: 'club_fee', kind: 'club_fee' as const, label: 'Club fee', sheetRow: null, gameDate: null },
    {
      key: 'game:10',
      kind: 'game' as const,
      label: 'Oct 25 · Alpha · Game #4, Fremont',
      sheetRow: 10,
      gameDate: '2026-10-25',
    },
  ]
  const ok = validatePaymentReportDraft({
    amount: '40',
    paidOn: TODAY,
    method: 'zelle',
    reference: ' ZF-1001 ',
    note: 'Sent from my phone',
    memo: ' CHW26BEN1114 ',
    selectedKeys: ['game:10', 'missing'],
    choices,
    today: TODAY,
  })
  assert.equal(ok.ok, true)
  if (!ok.ok) return
  assert.equal(ok.draft.amount, 4000)
  assert.equal(ok.draft.reference, 'ZF-1001')
  assert.equal(ok.draft.memo, 'CHW26BEN1114')
  assert.deepEqual(ok.draft.covers, [
    {
      kind: 'game',
      label: 'Oct 25 · Alpha · Game #4, Fremont',
      sheetRow: 10,
      gameDate: '2026-10-25',
    },
  ])

  const future = validatePaymentReportDraft({
    amount: '10',
    paidOn: '2026-12-06',
    method: 'cash',
    reference: '',
    note: '',
    memo: '',
    selectedKeys: [],
    choices,
    today: TODAY,
  })
  assert.equal(future.ok, false)
  if (future.ok) return
  assert.match(future.error, /future/)

  const zero = validatePaymentReportDraft({
    amount: '0',
    paidOn: TODAY,
    method: 'zelle',
    reference: '',
    note: '',
    memo: '',
    selectedKeys: [],
    choices,
    today: TODAY,
  })
  assert.equal(zero.ok, false)
})

test('filters by status and paid date', () => {
  const rows = [
    report({ id: 'early', status: 'reported', amount: 100, paidOn: '2026-11-01' }),
    report({ id: 'mid', status: 'confirmed', amount: 200, paidOn: '2026-11-15' }),
    report({ id: 'late', status: 'rejected', amount: 300, paidOn: '2026-12-01' }),
  ]
  assert.deepEqual(
    filterPaymentReports(rows, { status: 'reported', from: '', to: '' }).map((row) => row.id),
    ['early'],
  )
  assert.deepEqual(
    filterPaymentReports(rows, { status: 'all', from: '2026-11-15', to: '2026-12-01' }).map((row) => row.id),
    ['mid', 'late'],
  )
  assert.deepEqual(
    filterPaymentReports(rows, { status: 'all', from: 'not-a-date', to: '' }).map((row) => row.id),
    ['early', 'mid', 'late'],
  )
})

test('csv quotes commas and names the Chase account', () => {
  const csv = paymentReportCsv([
    {
      ...report({
        id: 'a',
        status: 'reported',
        amount: 4000,
        reference: 'ZF-1001',
        note: 'Paid, "games"',
        covers: [{ kind: 'game', label: 'Oct 25 · Alpha', sheetRow: 10, gameDate: '2026-10-25' }],
      }),
      playerName: 'Ben Thomas',
    },
    {
      ...report({
        id: 'b',
        status: 'rejected',
        amount: 1500,
        rejectionReason: '=not a formula',
        note: null,
      }),
      playerName: 'Anmol, Sharma',
    },
  ])
  assert.ok(csv.startsWith('\uFEFF'))
  assert.match(csv, /Chase TOTAL CHECKING ending 2287/)
  assert.equal(csv.includes(CHASE_STATEMENT_ACCOUNT), true)
  assert.match(csv, /"Paid, ""games"""/)
  assert.match(csv, /"Anmol, Sharma"/)
  assert.match(csv, /'=not a formula/)
  assert.match(csv, /40\.00/)
  assert.match(csv, /Reported \(pending\)/)
  assert.match(csv, /Not found/)
  assert.equal(csv.includes('-$40.00'), false)
})

test('parser keeps a valid report and drops a broken one', () => {
  const parsed = parsePaymentReports([
    {
      id: 'a',
      profile_id: '11111111-1111-4111-8111-111111111111',
      amount: 4000,
      paid_on: '2026-12-01',
      method: 'venmo',
      reference: null,
      note: 'club night',
      memo: 'CHW26BEN1114',
      covers: [
        { kind: 'club_fee', label: 'Club fee', sheet_row: null, game_date: null },
        { kind: 'nope', label: 'Skip me' },
      ],
      status: 'reported',
      rejection_reason: null,
      reviewed_by: null,
      reviewed_at: null,
      created_at: '2026-12-01T20:00:00.000Z',
      updated_at: '2026-12-01T20:00:00.000Z',
    },
    { id: 'bad', amount: 'nope' },
  ])
  assert.equal(parsed.length, 1)
  assert.equal(parsed[0]?.method, 'venmo')
  assert.equal(parsed[0]?.covers.length, 1)
  assert.equal(parsed[0]?.covers[0]?.kind, 'club_fee')
})

test('cover choices offer the club fee and each game expense', () => {
  const account: SheetAccount = {
    id: 'ben',
    sheetKey: 'ben',
    sheetName: 'Ben Thomas',
    profileId: 'preview',
    clubStatus: 'Active',
    clubFeeCents: 10000,
    clubFeeStatus: null,
    umpiringFeeCents: 500,
    umpiringStatus: null,
    receivedSaroCents: 0,
    receivedBenCents: 10000,
    receivedTotalCents: 10000,
    gameChargesTotalCents: 4000,
    balanceDueCents: -4000,
    paymentNotes: null,
    sheetCreditCents: 0,
    manualCreditCents: 0,
  }
  const charge: SheetCharge = {
    id: 'c1',
    sheetKey: 'ben',
    sheetName: 'Ben Thomas',
    profileId: 'preview',
    sheetRow: 4,
    chargeDate: '2026-10-25',
    chargeType: 'Game #4',
    gameLabel: 'Game #4',
    chargeKind: 'dues',
    team: 'Alpha',
    ground: 'Milpitas',
    amountCents: 2000,
    reconStatus: null,
  }
  const ledger = buildPlayerLedger([account], [charge])
  const fromSheet = coverChoices(ledger, [])
  assert.deepEqual(
    fromSheet.map((choice) => choice.label),
    ['Club fee', 'Umpiring fee', 'Game #4 · Alpha · Milpitas'],
  )
  const fromLedger = coverChoices(ledger, [
    {
      key: 'game-4',
      sheetRow: 10,
      gameDate: '2026-10-25',
      team: 'Alpha',
      gameNo: 4,
      ground: 'Milpitas',
      duesCents: 2000,
      paidCents: 0,
      unsettledCents: 2000,
      memo: null,
    },
  ])
  assert.equal(fromLedger[0]?.label, 'Club fee')
  assert.equal(fromLedger[1]?.label, 'Umpiring fee')
  assert.equal(fromLedger[2]?.key, 'game:10')
  assert.match(fromLedger[2]?.label ?? '', /Game #4, Milpitas/)
})
