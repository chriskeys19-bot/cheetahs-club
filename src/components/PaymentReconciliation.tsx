import { useEffect, useId, useState } from 'react'
import { memberLabel } from '../lib/dues.ts'
import { formatDateOnly } from '../lib/format.ts'
import { formatCents } from '../lib/money.ts'
import {
  CHASE_STATEMENT_ACCOUNT,
  comparePaymentReports,
  coverSummary,
  filterPaymentReports,
  paymentMethodLabel,
  paymentReportCsv,
  paymentReportsUnavailableMessage,
  reportStatusClass,
  reportStatusLabel,
  type PaymentReport,
  type ReportStatusFilter,
} from '../lib/paymentReports.ts'
import {
  confirmPaymentReport,
  loadPaymentReports,
  rejectPaymentReport,
} from '../lib/paymentReportStore.ts'
import { supabase } from '../lib/supabase.ts'

const STATUS_FILTERS: { id: ReportStatusFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'reported', label: 'Reported' },
  { id: 'confirmed', label: 'Confirmed' },
  { id: 'rejected', label: 'Not found' },
]

function playerName(names: Record<string, string>, profileId: string): string {
  const full = names[profileId]
  return memberLabel(full ? { full_name: full } : undefined, profileId)
}

function downloadCsv(csv: string) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'cheetahs-dues-reports-chase-2287.csv'
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export function PaymentReconciliation({
  isAdmin,
  reports: givenReports,
  names: givenNames,
  loading: givenLoading,
  unavailable: givenUnavailable,
  error: givenError,
  onConfirm,
  onReject,
}: {
  isAdmin: boolean
  reports?: PaymentReport[]
  names?: Record<string, string>
  loading?: boolean
  unavailable?: boolean
  error?: string | null
  onConfirm?: (id: string) => Promise<string | null>
  onReject?: (id: string, reason: string) => Promise<string | null>
}) {
  const fieldId = useId()
  const live = givenReports === undefined
  const [loaded, setLoaded] = useState<PaymentReport[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(live)
  const [unavailable, setUnavailable] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<ReportStatusFilter>('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [token, setToken] = useState(0)
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [rejectingId, setRejectingId] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    if (!live) return
    let cancel = false
    const namesPromise = supabase
      ? supabase.rpc('dues_roster')
      : Promise.resolve({ data: [], error: null })
    Promise.all([loadPaymentReports(null), namesPromise]).then(([reportsResult, rosterResult]) => {
      if (cancel) return
      const nextNames: Record<string, string> = {}
      if (Array.isArray(rosterResult.data)) {
        for (const item of rosterResult.data) {
          if (!item || typeof item !== 'object') continue
          const row = item as Record<string, unknown>
          if (typeof row.id !== 'string') continue
          if (typeof row.full_name === 'string' && row.full_name.trim()) nextNames[row.id] = row.full_name
        }
      }
      setLoaded(reportsResult.reports)
      setNames(nextNames)
      setUnavailable(reportsResult.unavailable)
      setError(reportsResult.error)
      setLoading(false)
    })
    return () => {
      cancel = true
    }
  }, [live, token])

  const reports = givenReports ?? loaded
  const nameBook = givenNames ?? names
  const isLoading = givenLoading ?? loading
  const isUnavailable = givenUnavailable ?? unavailable
  const loadError = givenError === undefined ? error : givenError
  const visible = filterPaymentReports(reports, { status, from, to }).slice().sort(comparePaymentReports)

  async function run(id: string, action: () => Promise<string | null>) {
    if (pendingId) return
    setPendingId(id)
    setActionError(null)
    try {
      const message = await action()
      if (message) {
        setActionError(message)
        return
      }
      setRejectingId(null)
      setReason('')
      if (live) setToken((value) => value + 1)
    } finally {
      setPendingId(null)
    }
  }

  function onExport() {
    const csv = paymentReportCsv(
      visible.map((row) => ({ ...row, playerName: playerName(nameBook, row.profileId) })),
    )
    downloadCsv(csv)
  }

  return (
    <section className="panel span-all" aria-labelledby="payment-reports-heading">
      <div className="section-heading">
        <p className="kicker">Chase check</p>
        <h2 id="payment-reports-heading">Reported payments</h2>
      </div>
      <p className="fine-print">
        Compare these with {CHASE_STATEMENT_ACCOUNT}. Confirming or rejecting a row does not change the sheet
        balance. The official balance still comes from money received on the winter dues sheet.
      </p>
      {!isAdmin ? (
        <p className="banner banner-note">You can review reported payments. Confirming a deposit is limited to an admin.</p>
      ) : null}
      {isUnavailable ? <p className="fine-print">{paymentReportsUnavailableMessage()}</p> : null}
      {loadError ? (
        <p className="banner banner-error" role="alert">
          {loadError}
        </p>
      ) : null}
      {actionError ? (
        <p className="banner banner-error" role="alert">
          {actionError}
        </p>
      ) : null}
      <div className="filter-bar filter-wrap" role="group" aria-label="Payment report status">
        {STATUS_FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            className="filter-chip"
            aria-pressed={status === item.id}
            onClick={() => setStatus(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="report-dates">
        <label htmlFor={`${fieldId}-from`}>
          From
          <input id={`${fieldId}-from`} type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        </label>
        <label htmlFor={`${fieldId}-to`}>
          To
          <input id={`${fieldId}-to`} type="date" value={to} onChange={(event) => setTo(event.target.value)} />
        </label>
      </div>
      {isAdmin && !isUnavailable ? (
        <div className="card-actions">
          <button type="button" className="button button-quiet" onClick={onExport} disabled={visible.length === 0}>
            Download CSV
          </button>
        </div>
      ) : null}
      {isLoading ? <p className="empty-copy">Loading reported payments…</p> : null}
      {!isLoading && !isUnavailable && visible.length === 0 ? (
        <p className="empty-copy">No reported payments match these filters.</p>
      ) : null}
      {visible.length > 0 ? (
        <ul className="card-list tiles">
          {visible.map((row) => {
            const covers = coverSummary(row.covers)
            const waiting = row.status === 'reported'
            return (
              <li key={row.id} className="info-card">
                <div className="tag-row">
                  <span className={reportStatusClass(row.status)}>{reportStatusLabel(row.status)}</span>
                  <span className="tag">{paymentMethodLabel(row.method)}</span>
                </div>
                <h3>{playerName(nameBook, row.profileId)}</h3>
                <p className="money-line">
                  <span>{formatCents(row.amount)}</span>
                  <span>Paid {formatDateOnly(row.paidOn)}</span>
                </p>
                <p className="fine-print">
                  {row.reference ? `Reference ${row.reference}` : 'No reference'}
                  {row.memo ? ` · Memo ${row.memo}` : ''}
                </p>
                {row.note ? <p>{row.note}</p> : null}
                {covers ? <p className="fine-print">Covers {covers}</p> : null}
                {row.status === 'rejected' && row.rejectionReason ? <p>Not found: {row.rejectionReason}</p> : null}
                {isAdmin && waiting ? (
                  <div className="card-actions">
                    <button
                      type="button"
                      className="button button-gold"
                      disabled={pendingId === row.id}
                      onClick={() =>
                        void run(row.id, () => (onConfirm ? onConfirm(row.id) : confirmPaymentReport(row.id)))
                      }
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      className="button button-quiet"
                      disabled={pendingId === row.id}
                      onClick={() => {
                        setRejectingId(row.id)
                        setReason('')
                        setActionError(null)
                      }}
                    >
                      Reject
                    </button>
                  </div>
                ) : null}
                {isAdmin && rejectingId === row.id ? (
                  <form
                    className="composer"
                    onSubmit={(event) => {
                      event.preventDefault()
                      void run(row.id, () =>
                        onReject ? onReject(row.id, reason) : rejectPaymentReport(row.id, reason),
                      )
                    }}
                  >
                    <label htmlFor={`${fieldId}-reason-${row.id}`}>Why was this deposit not found?</label>
                    <textarea
                      id={`${fieldId}-reason-${row.id}`}
                      className="note-field"
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                      maxLength={500}
                      rows={2}
                      required
                    />
                    <div className="composer-row">
                      <button
                        type="button"
                        className="button button-quiet"
                        onClick={() => setRejectingId(null)}
                        disabled={pendingId === row.id}
                      >
                        Cancel
                      </button>
                      <button type="submit" className="button button-gold" disabled={pendingId === row.id}>
                        {pendingId === row.id ? 'Saving…' : 'Reject report'}
                      </button>
                    </div>
                  </form>
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : null}
    </section>
  )
}
