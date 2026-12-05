import { useEffect, useId, useState } from 'react'
import { memberLabel } from '../lib/dues.ts'
import { formatCents } from '../lib/money.ts'
import { formatDateOnly, pacificDateInput } from '../lib/format.ts'
import {
  CHASE_STATEMENT_ACCOUNT,
  clarificationWaitingText,
  comparePlayerResponses,
  coverSummary,
  duesResponseCsv,
  duesResponsesUnavailableMessage,
  filterPlayerResponses,
  openClarificationCount,
  paidWaitingText,
  responseKindLabel,
  responseStatusClass,
  responseStatusLabel,
  type PlayerResponse,
  type ResponseListFilter,
} from '../lib/duesResponses.ts'
import {
  loadPlayerResponses,
  missPlayerResponse,
  resolvePlayerResponse,
  verifyPlayerResponse,
} from '../lib/duesResponseStore.ts'
import { supabase } from '../lib/supabase.ts'

const FILTERS: { id: ResponseListFilter; label: string }[] = [
  { id: 'clarification', label: 'Need clarification' },
  { id: 'paid', label: 'Paid' },
  { id: 'resolved', label: 'Resolved' },
]

function playerName(names: Record<string, string>, profileId: string): string {
  const full = names[profileId]
  return memberLabel(full ? { full_name: full } : undefined, profileId)
}

function markedDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return formatDateOnly(pacificDateInput(date))
}

function downloadCsv(csv: string) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'cheetahs-dues-responses-chase-2287.csv'
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export function DuesResponses({
  isAdmin,
  responses: givenResponses,
  names: givenNames,
  loading: givenLoading,
  unavailable: givenUnavailable,
  error: givenError,
  onVerify,
  onMiss,
  onResolve,
}: {
  isAdmin: boolean
  responses?: PlayerResponse[]
  names?: Record<string, string>
  loading?: boolean
  unavailable?: boolean
  error?: string | null
  onVerify?: (id: string) => Promise<string | null>
  onMiss?: (id: string) => Promise<string | null>
  onResolve?: (id: string, reply: string) => Promise<string | null>
}) {
  const fieldId = useId()
  const live = givenResponses === undefined
  const [loaded, setLoaded] = useState<PlayerResponse[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(live)
  const [unavailable, setUnavailable] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<ResponseListFilter>('clarification')
  const [token, setToken] = useState(0)
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [resolvingId, setResolvingId] = useState<string | null>(null)
  const [reply, setReply] = useState('')
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    if (!live) return
    let cancel = false
    const namesPromise = supabase ? supabase.rpc('dues_roster') : Promise.resolve({ data: [], error: null })
    Promise.all([loadPlayerResponses(null), namesPromise]).then(([result, rosterResult]) => {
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
      setLoaded(result.responses)
      setNames(nextNames)
      setUnavailable(result.unavailable)
      setError(result.error)
      setLoading(false)
    })
    return () => {
      cancel = true
    }
  }, [live, token])

  const responses = givenResponses ?? loaded
  const nameBook = givenNames ?? names
  const isLoading = givenLoading ?? loading
  const isUnavailable = givenUnavailable ?? unavailable
  const loadError = givenError === undefined ? error : givenError
  const visible = filterPlayerResponses(responses, filter).slice().sort(comparePlayerResponses)
  const openCount = openClarificationCount(responses)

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
      setResolvingId(null)
      setReply('')
      if (live) setToken((value) => value + 1)
    } finally {
      setPendingId(null)
    }
  }

  function onExport() {
    downloadCsv(
      duesResponseCsv(visible.map((row) => ({ ...row, playerName: playerName(nameBook, row.profileId) }))),
    )
  }

  return (
    <section className="panel span-all" aria-labelledby="dues-responses-heading">
      <div className="section-heading">
        <p className="kicker">Chase check</p>
        <h2 id="dues-responses-heading">Dues responses</h2>
      </div>
      <p className="fine-print">
        Compare these with {CHASE_STATEMENT_ACCOUNT}. Marking a row verified, not found, or resolved does not change
        the sheet balance. Open clarifications: {openCount}.
      </p>
      {!isAdmin ? (
        <p className="banner banner-note">You can read dues responses. Resolving them is limited to an admin.</p>
      ) : null}
      {isUnavailable ? <p className="fine-print">{duesResponsesUnavailableMessage()}</p> : null}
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
      <div className="filter-bar filter-wrap" role="group" aria-label="Dues response filters">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            className="filter-chip"
            aria-pressed={filter === item.id}
            onClick={() => setFilter(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {isAdmin && !isUnavailable ? (
        <div className="card-actions">
          <button type="button" className="button button-quiet" onClick={onExport} disabled={visible.length === 0}>
            Download CSV
          </button>
        </div>
      ) : null}
      {isLoading ? <p className="empty-copy">Loading dues responses…</p> : null}
      {!isLoading && !isUnavailable && visible.length === 0 ? (
        <p className="empty-copy">
          {filter === 'clarification'
            ? 'No open clarification requests.'
            : filter === 'paid'
              ? 'No open paid responses.'
              : 'No resolved responses.'}
        </p>
      ) : null}
      {visible.length > 0 ? (
        <ul className="card-list tiles">
          {visible.map((row) => {
            const covers = coverSummary(row.covers)
            const open = row.status === 'open'
            return (
              <li key={row.id} className="info-card">
                <div className="tag-row">
                  <span className={responseStatusClass(row.status)}>{responseStatusLabel(row.status)}</span>
                  <span className="tag">{responseKindLabel(row.kind)}</span>
                </div>
                <h3>{playerName(nameBook, row.profileId)}</h3>
                <p className="money-line">
                  <span>Balance {formatCents(row.balanceCents)}</span>
                  <span>{markedDate(row.createdAt)}</span>
                </p>
                {row.kind === 'paid' && open ? <p className="fine-print">{paidWaitingText(row.updatedAt)}</p> : null}
                {row.kind === 'clarification' && open ? (
                  <p className="fine-print">{clarificationWaitingText(row.updatedAt)}</p>
                ) : null}
                {row.note ? <p>{row.note}</p> : null}
                {covers ? <p className="fine-print">About {covers}</p> : null}
                {row.reply ? <p>Reply: {row.reply}</p> : null}
                {isAdmin && open && row.kind === 'paid' ? (
                  <div className="card-actions">
                    <button
                      type="button"
                      className="button button-gold"
                      disabled={pendingId === row.id}
                      onClick={() => void run(row.id, () => (onVerify ? onVerify(row.id) : verifyPlayerResponse(row.id)))}
                    >
                      Verified
                    </button>
                    <button
                      type="button"
                      className="button button-quiet"
                      disabled={pendingId === row.id}
                      onClick={() => void run(row.id, () => (onMiss ? onMiss(row.id) : missPlayerResponse(row.id)))}
                    >
                      Not found
                    </button>
                  </div>
                ) : null}
                {isAdmin && open && row.kind === 'clarification' && resolvingId !== row.id ? (
                  <div className="card-actions">
                    <button
                      type="button"
                      className="button button-gold"
                      disabled={pendingId === row.id}
                      onClick={() => {
                        setResolvingId(row.id)
                        setReply('')
                        setActionError(null)
                      }}
                    >
                      Resolve
                    </button>
                  </div>
                ) : null}
                {isAdmin && resolvingId === row.id ? (
                  <form
                    className="composer"
                    onSubmit={(event) => {
                      event.preventDefault()
                      void run(row.id, () =>
                        onResolve ? onResolve(row.id, reply) : resolvePlayerResponse(row.id, reply),
                      )
                    }}
                  >
                    <label htmlFor={`${fieldId}-reply-${row.id}`}>Reply for the player</label>
                    <textarea
                      id={`${fieldId}-reply-${row.id}`}
                      className="note-field"
                      value={reply}
                      onChange={(event) => setReply(event.target.value)}
                      maxLength={500}
                      rows={2}
                      placeholder="Optional"
                    />
                    <div className="composer-row">
                      <button
                        type="button"
                        className="button button-quiet"
                        onClick={() => setResolvingId(null)}
                        disabled={pendingId === row.id}
                      >
                        Cancel
                      </button>
                      <button type="submit" className="button button-gold" disabled={pendingId === row.id}>
                        {pendingId === row.id ? 'Saving…' : 'Mark resolved'}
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
