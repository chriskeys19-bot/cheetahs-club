import { useEffect, useState } from 'react'
import { coverChoices, duesResponsesUnavailableMessage, type PlayerResponse } from '../lib/duesResponses.ts'
import { loadPlayerResponses, savePlayerResponse, undoPlayerResponse } from '../lib/duesResponseStore.ts'
import { buildPlayerLedger, duesUrl, zelleMemo, type LedgerExpense } from '../lib/sheetLedger.ts'
import { loadSheetMember, syncFinanceSheet, type SheetMemberDesk } from '../lib/sheetDues.ts'
import { DuesBalanceActions } from './DuesBalanceActions.tsx'
import { SheetDuesView } from './SheetDuesView.tsx'

const emptyDesk: SheetMemberDesk = {
  settings: {
    zelleEmail: 'treasurercheetahscricket@gmail.com',
    reminderMmdd: '1114',
  },
  meta: null,
  status: null,
  accounts: [],
  charges: [],
  ledgerRows: [],
  memo: null,
  roster: [],
}

export function SheetDuesSection({
  memberId,
  staff,
  isAdmin,
  selfName,
  viewingSelf,
  wrongLink,
  invalidLink,
  canRespond,
}: {
  memberId: string
  staff: boolean
  isAdmin: boolean
  selfName: string | null
  viewingSelf: boolean
  wrongLink: boolean
  invalidLink: boolean
  /** A parent marking the selected child’s dues. Defaults to the member viewing their own page. */
  canRespond?: boolean
}) {
  const [desk, setDesk] = useState<SheetMemberDesk>(emptyDesk)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshError, setRefreshError] = useState<string | null>(null)
  const [token, setToken] = useState(0)
  const [responses, setResponses] = useState<PlayerResponse[]>([])
  const [responsesReady, setResponsesReady] = useState(false)
  const [responsesUnavailable, setResponsesUnavailable] = useState(false)
  const [responsesError, setResponsesError] = useState<string | null>(null)

  useEffect(() => {
    let cancel = false
    loadSheetMember({ memberId, staff }).then((result) => {
      if (cancel) return
      setDesk(result.desk)
      setError(result.error)
      setLoading(false)
    })
    return () => {
      cancel = true
    }
  }, [memberId, staff, token])

  useEffect(() => {
    let cancel = false
    loadPlayerResponses(memberId).then((result) => {
      if (cancel) return
      setResponses(result.responses)
      setResponsesUnavailable(result.unavailable)
      setResponsesError(result.error)
      setResponsesReady(true)
    })
    return () => {
      cancel = true
    }
  }, [memberId, token])

  const rosterName = desk.roster.find((row) => row.id === memberId)?.fullName ?? null
  const memberName = viewingSelf ? selfName : rosterName
  const ledger = loading || error ? null : buildPlayerLedger(desk.accounts, desk.charges)
  const expenses: LedgerExpense[] = desk.ledgerRows.map((row) => ({
    key: row.id,
    sheetRow: row.sheetRow,
    gameDate: row.gameDate,
    team: row.team,
    gameNo: row.gameNo,
    ground: row.ground,
    duesCents: row.duesCents,
    paidCents: row.paidCents,
    unsettledCents: row.unsettledCents,
    memo: row.memo,
  }))
  const origin = typeof window === 'undefined' ? 'https://cheetahs-club.pages.dev' : window.location.origin
  const memoText = zelleMemo(memberName, desk.memo?.memoToken ?? null, desk.settings.reminderMmdd)
  const showBalanceActions = Boolean(ledger && (ledger.state === 'paid' || ledger.state === 'owed'))

  async function onRefresh() {
    if (refreshing) return
    setRefreshing(true)
    setRefreshError(null)
    setNotice(null)
    const result = await syncFinanceSheet(false)
    setRefreshing(false)
    if (result.error) {
      setRefreshError(result.error)
      setToken((value) => value + 1)
      return
    }
    setNotice(result.notice)
    setToken((value) => value + 1)
  }

  return (
    <SheetDuesView
      loading={loading}
      error={error}
      notice={notice}
      memberName={memberName}
      ledger={ledger}
      expenses={expenses}
      syncedAt={desk.meta?.syncedAt ?? null}
      lastAttemptFailed={desk.meta?.lastAttemptFailed ?? false}
      lastAttemptAt={desk.meta?.lastAttemptAt ?? null}
      syncSource={desk.meta?.syncSource ?? null}
      syncError={desk.status?.syncError ?? null}
      zelleEmail={desk.settings.zelleEmail}
      memo={memoText}
      balanceActions={
        loading || !showBalanceActions || !ledger ? null : (
          <DuesBalanceActions
            responses={responses}
            ready={responsesReady}
            unavailable={responsesUnavailable}
            unavailableMessage={duesResponsesUnavailableMessage(staff)}
            error={responsesError}
            canAct={(canRespond ?? viewingSelf) && !responsesUnavailable}
            balanceCents={ledger.balanceDueCents}
            choices={coverChoices(ledger, expenses)}
            onSave={async (draft, openId) => {
              const message = await savePlayerResponse(draft, openId, memberId)
              if (!message) setToken((value) => value + 1)
              return message
            }}
            onUndo={async (id) => {
              const message = await undoPlayerResponse(id)
              if (!message) setToken((value) => value + 1)
              return message
            }}
          />
        )
      }
      showSync={isAdmin}
      refreshing={refreshing}
      refreshError={refreshError}
      onRefresh={() => void onRefresh()}
      duesLink={staff ? duesUrl(origin, memberId) : null}
      wrongLink={wrongLink}
      invalidLink={invalidLink}
      absentLabel={
        viewingSelf
          ? 'Your name is not on the latest club sheet. A captain can link the sheet name to you.'
          : 'This member is not on the latest club sheet.'
      }
    />
  )
}
