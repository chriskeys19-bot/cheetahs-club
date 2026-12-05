import { useState } from 'react'
import { DuesBalanceActions } from '../components/DuesBalanceActions.tsx'
import { DuesResponses } from '../components/DuesResponses.tsx'
import { SheetDuesView } from '../components/SheetDuesView.tsx'
import {
  coverChoices,
  openClarificationCount,
  type PlayerResponse,
  type ResponseDraft,
} from '../lib/duesResponses.ts'
import { buildPlayerLedger, zelleMemo, type LedgerExpense, type SheetAccount } from '../lib/sheetLedger.ts'

const BEN = '99999999-9999-4999-8999-999999999999'
const ANMOL = '11111111-1111-4111-8111-111111111111'
const CHRIS = '22222222-2222-4222-8222-222222222222'

const names: Record<string, string> = {
  [BEN]: 'Ben Thomas',
  [ANMOL]: 'Anmol Sharma',
  [CHRIS]: 'Christopher Selvaraj',
}

function account(): SheetAccount {
  return {
    id: 'ben',
    sheetKey: 'ben',
    sheetName: 'Ben Thomas',
    profileId: BEN,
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
}

const expenses: LedgerExpense[] = [
  {
    key: 'game-4',
    sheetRow: 10,
    gameDate: '2026-10-25',
    team: 'Alpha',
    gameNo: 4,
    ground: 'Fremont Central Park',
    duesCents: 2000,
    paidCents: 0,
    unsettledCents: 2000,
    memo: null,
  },
  {
    key: 'game-5',
    sheetRow: 12,
    gameDate: '2026-11-02',
    team: 'Cheetahs',
    gameNo: 5,
    ground: 'Milpitas',
    duesCents: 2000,
    paidCents: 0,
    unsettledCents: 2000,
    memo: null,
  },
]

function seed(): PlayerResponse[] {
  const now = '2026-12-01T20:00:00.000Z'
  return [
    {
      id: 'open-anmol',
      profileId: ANMOL,
      kind: 'clarification',
      status: 'open',
      balanceCents: -8000,
      note: 'The Nov 2 game looks like it was charged twice.',
      reply: null,
      covers: [{ kind: 'game', label: 'Nov 2 · Cheetahs · Game #5, Milpitas', sheetRow: 12, gameDate: '2026-11-02' }],
      createdAt: now,
      updatedAt: now,
      reviewedBy: null,
      reviewedAt: null,
    },
    {
      id: 'open-chris',
      profileId: CHRIS,
      kind: 'paid',
      status: 'open',
      balanceCents: -2500,
      note: null,
      reply: null,
      covers: [],
      createdAt: '2026-11-20T20:00:00.000Z',
      updatedAt: '2026-11-20T20:00:00.000Z',
      reviewedBy: null,
      reviewedAt: null,
    },
    {
      id: 'resolved-saro',
      profileId: BEN,
      kind: 'clarification',
      status: 'resolved',
      balanceCents: -1500,
      note: 'Membership looked paid already.',
      reply: 'The sheet credit covers that. Balance is the games only.',
      covers: [{ kind: 'club_fee', label: 'Club fee', sheetRow: null, gameDate: null }],
      createdAt: '2026-11-12T20:00:00.000Z',
      updatedAt: '2026-11-13T20:00:00.000Z',
      reviewedBy: BEN,
      reviewedAt: '2026-11-13T20:00:00.000Z',
    },
  ]
}

export function PaymentReportsPreviewPage() {
  const [responses, setResponses] = useState<PlayerResponse[]>(seed)
  const ledger = buildPlayerLedger([account()], [])
  const memo = zelleMemo('Ben Thomas', null, '1114')
  const benRows = responses.filter((row) => row.profileId === BEN)
  const badge = openClarificationCount(responses)

  async function onSave(draft: ResponseDraft, openId: string | null): Promise<string | null> {
    const now = new Date().toISOString()
    setResponses((current) => {
      if (openId) {
        return current.map((row) =>
          row.id === openId && row.status === 'open'
            ? {
                ...row,
                ...draft,
                note: draft.kind === 'paid' ? null : draft.note,
                covers: draft.kind === 'paid' ? [] : draft.covers,
                updatedAt: now,
                createdAt: now,
              }
            : row,
        )
      }
      return [
        {
          id: crypto.randomUUID(),
          profileId: BEN,
          status: 'open',
          reply: null,
          reviewedBy: null,
          reviewedAt: null,
          createdAt: now,
          updatedAt: now,
          kind: draft.kind,
          balanceCents: draft.balanceCents,
          note: draft.kind === 'paid' ? null : draft.note,
          covers: draft.kind === 'paid' ? [] : draft.covers,
        },
        ...current,
      ]
    })
    return null
  }

  async function onUndo(id: string): Promise<string | null> {
    setResponses((current) => current.filter((row) => !(row.id === id && row.status === 'open' && row.profileId === BEN)))
    return null
  }

  async function closePaid(id: string, status: 'verified' | 'not_found'): Promise<string | null> {
    const now = new Date().toISOString()
    setResponses((current) =>
      current.map((row) =>
        row.id === id && row.status === 'open' && row.kind === 'paid'
          ? { ...row, status, reviewedBy: BEN, reviewedAt: now, updatedAt: now }
          : row,
      ),
    )
    return null
  }

  async function onResolve(id: string, reply: string): Promise<string | null> {
    const now = new Date().toISOString()
    const note = reply.trim()
    setResponses((current) =>
      current.map((row) =>
        row.id === id && row.status === 'open' && row.kind === 'clarification'
          ? { ...row, status: 'resolved', reply: note.length > 0 ? note : null, reviewedBy: BEN, reviewedAt: now, updatedAt: now }
          : row,
      ),
    )
    return null
  }

  return (
    <main className="page dues-desk">
      <header className="page-intro span-all">
        <p className="kicker">Preview</p>
        <h1>Dues responses</h1>
        <p className="lede">
          Fixture data. Paid and Need clarification do not change the -$40.00 sheet balance. These rows are not from
          Supabase.
        </p>
      </header>
      <div id="player-log">
        <SheetDuesView
          loading={false}
          error={null}
          notice={null}
          memberName="Ben Thomas"
          ledger={ledger}
          expenses={expenses}
          syncedAt="2026-12-01T20:40:00.000Z"
          lastAttemptFailed={false}
          lastAttemptAt={null}
          syncSource="scheduled"
          syncError={null}
          zelleEmail="treasurercheetahscricket@gmail.com"
          memo={memo}
          showSync={false}
          refreshing={false}
          refreshError={null}
          onRefresh={null}
          duesLink={null}
          wrongLink={false}
          invalidLink={false}
          balanceActions={
            <DuesBalanceActions
              responses={benRows}
              ready
              unavailable={false}
              unavailableMessage=""
              error={null}
              canAct
              balanceCents={ledger.balanceDueCents}
              choices={coverChoices(ledger, expenses)}
              onSave={onSave}
              onUndo={onUndo}
            />
          }
          headingId="preview-player-log"
        />
      </div>
      <div id="admin-reconcile">
        <nav className="preview-dues-nav" id="dues-nav-badge" aria-label="Dues navigation sample">
          <span className="preview-dues-link">
            Dues
            {badge > 0 ? <span className="nav-count">{badge}</span> : null}
          </span>
        </nav>
        <DuesResponses
          isAdmin
          responses={responses}
          names={names}
          loading={false}
          unavailable={false}
          error={null}
          onVerify={(id) => closePaid(id, 'verified')}
          onMiss={(id) => closePaid(id, 'not_found')}
          onResolve={onResolve}
        />
      </div>
    </main>
  )
}
