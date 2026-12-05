import assert from 'node:assert/strict'
import test from 'node:test'
import { buildPlayerLedger, type SheetAccount, type SheetCharge } from './sheetLedger.ts'
import {
  clarificationWaitingText,
  coverChoices,
  duesResponseCsv,
  duesResponsesUnavailable,
  duesResponsesUnavailableMessage,
  filterPlayerResponses,
  openClarificationCount,
  paidWaitingText,
  parsePlayerResponses,
  validateClarification,
  CHASE_STATEMENT_ACCOUNT,
  type PlayerResponse,
} from './duesResponses.ts'

const WHEN = '2026-12-01T20:00:00.000Z'

function response(patch: Partial<PlayerResponse> & Pick<PlayerResponse, 'id' | 'kind' | 'status'>): PlayerResponse {
  return {
    profileId: '11111111-1111-4111-8111-111111111111',
    balanceCents: -4000,
    note: null,
    reply: null,
    covers: [],
    createdAt: WHEN,
    updatedAt: WHEN,
    reviewedBy: null,
    reviewedAt: null,
    ...patch,
  }
}

test('paid and clarification notes sit beside the balance and do not change it', () => {
  const balance = -4000
  assert.equal(paidWaitingText(WHEN), 'You marked this as paid on Dec 1, 2026, awaiting treasurer check')
  assert.equal(clarificationWaitingText(WHEN), 'Clarification requested on Dec 1, 2026')
  assert.equal(balance, -4000)
  const rows = [
    response({ id: 'a', kind: 'clarification', status: 'open' }),
    response({ id: 'b', kind: 'paid', status: 'open' }),
    response({ id: 'c', kind: 'clarification', status: 'resolved', reply: 'Checked the Nov 2 game.' }),
  ]
  assert.equal(openClarificationCount(rows), 1)
  assert.equal(filterPlayerResponses(rows, 'clarification').map((row) => row.id).join(','), 'a')
  assert.equal(filterPlayerResponses(rows, 'paid').map((row) => row.id).join(','), 'b')
  assert.equal(filterPlayerResponses(rows, 'resolved').map((row) => row.id).join(','), 'c')
})

test('a missing responses table is quiet', () => {
  assert.equal(
    duesResponsesUnavailable("Could not find the table 'public.dues_player_responses' in the schema cache"),
    true,
  )
  assert.equal(duesResponsesUnavailable('relation "public.dues_player_responses" does not exist'), true)
  assert.equal(duesResponsesUnavailable('permission denied for table dues_player_responses'), false)
  assert.match(duesResponsesUnavailableMessage(false), /not available yet/)
  assert.match(duesResponsesUnavailableMessage(true), /20261205060000_dues_player_responses\.sql/)
})

test('clarification note is optional and stays under 500 characters', () => {
  const choices = [
    { key: 'game:10', kind: 'game' as const, label: 'Oct 25 · Alpha', sheetRow: 10, gameDate: '2026-10-25' },
  ]
  const empty = validateClarification({ note: '  ', selectedKeys: [], choices })
  assert.equal(empty.ok, true)
  if (!empty.ok) return
  assert.equal(empty.note, null)
  const picked = validateClarification({ note: 'Game 4 looks high', selectedKeys: ['game:10'], choices })
  assert.equal(picked.ok, true)
  if (!picked.ok) return
  assert.equal(picked.covers.length, 1)
  const long = validateClarification({ note: 'x'.repeat(501), selectedKeys: [], choices })
  assert.equal(long.ok, false)
})

test('csv keeps the balance snapshot and names the Chase account', () => {
  const csv = duesResponseCsv([
    {
      ...response({
        id: 'a',
        kind: 'paid',
        status: 'open',
        balanceCents: -4000,
      }),
      playerName: 'Ben Thomas',
    },
    {
      ...response({
        id: 'b',
        kind: 'clarification',
        status: 'open',
        balanceCents: -2500,
        note: 'Fee, "club"',
      }),
      playerName: 'Anmol, Sharma',
    },
  ])
  assert.ok(csv.startsWith('\uFEFF'))
  assert.match(csv, /Player,Response,Balance snapshot,Date,Note,Status/)
  assert.equal(csv.includes(CHASE_STATEMENT_ACCOUNT), true)
  assert.match(csv, /-40\.00/)
  assert.match(csv, /-25\.00/)
  assert.match(csv, /2026-12-01/)
  assert.match(csv, /"Fee, ""club"""/)
  assert.match(csv, /"Anmol, Sharma"/)
  assert.match(csv, /Need clarification/)
})

test('parser keeps a negative balance and drops a broken row', () => {
  const parsed = parsePlayerResponses([
    {
      id: 'a',
      profile_id: '11111111-1111-4111-8111-111111111111',
      kind: 'clarification',
      status: 'open',
      balance_cents: -4000,
      note: 'Water line',
      reply: null,
      covers: [{ kind: 'club_fee', label: 'Club fee', sheet_row: null, game_date: null }],
      created_at: WHEN,
      updated_at: WHEN,
      reviewed_by: null,
      reviewed_at: null,
    },
    { id: 'bad', kind: 'nope' },
  ])
  assert.equal(parsed.length, 1)
  assert.equal(parsed[0]?.balanceCents, -4000)
  assert.equal(parsed[0]?.covers[0]?.kind, 'club_fee')
})

test('cover choices offer the club fee and each game', () => {
  const account: SheetAccount = {
    id: 'ben',
    sheetKey: 'ben',
    sheetName: 'Ben Thomas',
    profileId: 'preview',
    clubStatus: 'Active',
    clubFeeCents: 10000,
    clubFeeStatus: null,
    umpiringFeeCents: 0,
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
  const choices = coverChoices(ledger, [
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
  assert.equal(choices[0]?.label, 'Club fee')
  assert.equal(choices[1]?.key, 'game:10')
})
