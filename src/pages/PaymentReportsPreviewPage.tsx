import { useState } from 'react'
import { LoggedPayments } from '../components/LoggedPayments.tsx'
import { PaymentReconciliation } from '../components/PaymentReconciliation.tsx'
import { SheetDuesView } from '../components/SheetDuesView.tsx'
import { pacificDateInput } from '../lib/format.ts'
import {
  balancePendingNote,
  coverChoices,
  reportedPendingCents,
  type PaymentReport,
  type PaymentReportDraft,
} from '../lib/paymentReports.ts'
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

function seed(): PaymentReport[] {
  return [
    {
      id: 'reported-ben',
      profileId: BEN,
      amount: 4000,
      paidOn: '2026-12-01',
      method: 'zelle',
      reference: 'ZF-1001',
      note: 'Sent from the phone Zelle app.',
      memo: 'CHW26BEN1114',
      covers: [
        { kind: 'game', label: 'Oct 25 · Alpha · Game #4, Fremont Central Park', sheetRow: 10, gameDate: '2026-10-25' },
        { kind: 'game', label: 'Nov 2 · Cheetahs · Game #5, Milpitas', sheetRow: 12, gameDate: '2026-11-02' },
      ],
      status: 'reported',
      rejectionReason: null,
      reviewedBy: null,
      reviewedAt: null,
      createdAt: '2026-12-01T19:00:00.000Z',
      updatedAt: '2026-12-01T19:00:00.000Z',
    },
    {
      id: 'confirmed-anmol',
      profileId: ANMOL,
      amount: 10000,
      paidOn: '2026-11-18',
      method: 'zelle',
      reference: 'ZF-8841',
      note: null,
      memo: 'CHW26ANMOL1114',
      covers: [{ kind: 'club_fee', label: 'Club fee', sheetRow: null, gameDate: null }],
      status: 'confirmed',
      rejectionReason: null,
      reviewedBy: BEN,
      reviewedAt: '2026-11-19T16:00:00.000Z',
      createdAt: '2026-11-18T18:00:00.000Z',
      updatedAt: '2026-11-19T16:00:00.000Z',
    },
    {
      id: 'rejected-chris',
      profileId: CHRIS,
      amount: 2500,
      paidOn: '2026-11-02',
      method: 'venmo',
      reference: null,
      note: 'Venmo to the club handle.',
      memo: null,
      covers: [],
      status: 'rejected',
      rejectionReason: 'No matching deposit on the Chase statement.',
      reviewedBy: BEN,
      reviewedAt: '2026-11-04T16:00:00.000Z',
      createdAt: '2026-11-02T18:00:00.000Z',
      updatedAt: '2026-11-04T16:00:00.000Z',
    },
  ]
}

export function PaymentReportsPreviewPage() {
  const [reports, setReports] = useState<PaymentReport[]>(seed)
  const ledger = buildPlayerLedger([account()], [])
  const memo = zelleMemo('Ben Thomas', null, '1114')
  const today = pacificDateInput()
  const mine = reports.filter((row) => row.profileId === BEN)
  const pendingNote = balancePendingNote(ledger.balanceDueCents, reportedPendingCents(mine))

  async function onSave(draft: PaymentReportDraft, id: string | null): Promise<string | null> {
    const now = new Date().toISOString()
    setReports((current) => {
      if (id) {
        return current.map((row) =>
          row.id === id && row.status === 'reported' ? { ...row, ...draft, updatedAt: now } : row,
        )
      }
      return [
        {
          id: crypto.randomUUID(),
          profileId: BEN,
          status: 'reported',
          rejectionReason: null,
          reviewedBy: null,
          reviewedAt: null,
          createdAt: now,
          updatedAt: now,
          ...draft,
        },
        ...current,
      ]
    })
    return null
  }

  async function onDelete(id: string): Promise<string | null> {
    setReports((current) => current.filter((row) => !(row.id === id && row.status === 'reported' && row.profileId === BEN)))
    return null
  }

  async function onConfirm(id: string): Promise<string | null> {
    const now = new Date().toISOString()
    setReports((current) =>
      current.map((row) =>
        row.id === id && row.status === 'reported'
          ? { ...row, status: 'confirmed', reviewedBy: BEN, reviewedAt: now, rejectionReason: null, updatedAt: now }
          : row,
      ),
    )
    return null
  }

  async function onReject(id: string, reason: string): Promise<string | null> {
    const rejection = reason.trim()
    if (!rejection) return 'Add a reason for why the deposit was not found.'
    const now = new Date().toISOString()
    setReports((current) =>
      current.map((row) =>
        row.id === id && row.status === 'reported'
          ? { ...row, status: 'rejected', rejectionReason: rejection, reviewedBy: BEN, reviewedAt: now, updatedAt: now }
          : row,
      ),
    )
    return null
  }

  return (
    <main className="page dues-desk">
      <header className="page-intro span-all">
        <p className="kicker">Preview</p>
        <h1>Payment reports</h1>
        <p className="lede">
          Fixture data for logging a payment and the treasurer check. The sheet balance stays -$40.00. These rows are
          not from Supabase.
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
          pendingNote={pendingNote}
          loggedPayments={
            <LoggedPayments
              reports={mine}
              ready
              unavailable={false}
              unavailableMessage=""
              error={null}
              canEdit
              owedCents={ledger.owedCents}
              memo={memo}
              choices={coverChoices(ledger, expenses)}
              today={today}
              onSave={onSave}
              onDelete={onDelete}
            />
          }
          headingId="preview-player-log"
        />
      </div>
      <div id="admin-reconcile">
        <PaymentReconciliation
          isAdmin
          reports={reports}
          names={names}
          loading={false}
          unavailable={false}
          error={null}
          onConfirm={onConfirm}
          onReject={onReject}
        />
      </div>
    </main>
  )
}
