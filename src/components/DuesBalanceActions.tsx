import { useId, useState, type FormEvent } from 'react'
import { formatCents } from '../lib/money.ts'
import {
  clarificationWaitingText,
  coverSummary,
  latestReviewed,
  openResponse,
  paidWaitingText,
  reviewedOutcomeText,
  validateClarification,
  type CoverChoice,
  type PlayerResponse,
  type ResponseDraft,
} from '../lib/duesResponses.ts'

export function DuesBalanceActions({
  responses,
  ready,
  unavailable,
  unavailableMessage,
  error,
  canAct,
  balanceCents,
  choices,
  onSave,
  onUndo,
}: {
  responses: PlayerResponse[]
  ready: boolean
  unavailable: boolean
  unavailableMessage: string
  error: string | null
  canAct: boolean
  balanceCents: number
  choices: CoverChoice[]
  onSave: (draft: ResponseDraft, openId: string | null) => Promise<string | null>
  onUndo: (id: string) => Promise<string | null>
}) {
  const fieldId = useId()
  const [clarify, setClarify] = useState(false)
  const [note, setNote] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [formError, setFormError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const current = openResponse(responses)
  const reviewed = latestReviewed(responses)
  const outcome = reviewed ? reviewedOutcomeText(reviewed) : null

  async function markPaid() {
    setClarify(false)
    setBusy(true)
    setActionError(null)
    setFormError(null)
    try {
      const message = await onSave(
        { kind: 'paid', balanceCents, note: null, covers: [] },
        current?.id ?? null,
      )
      if (message) {
        setActionError(message)
        return
      }
      setClarify(false)
    } finally {
      setBusy(false)
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const result = validateClarification({ note, selectedKeys: selected, choices })
    if (!result.ok) {
      setFormError(result.error)
      return
    }
    setBusy(true)
    setFormError(null)
    try {
      const message = await onSave(
        { kind: 'clarification', balanceCents, note: result.note, covers: result.covers },
        current?.id ?? null,
      )
      if (message) {
        setFormError(message)
        return
      }
      setClarify(false)
      setNote('')
      setSelected([])
    } finally {
      setBusy(false)
    }
  }

  async function undo() {
    if (!current) return
    if (!window.confirm('Undo this response?')) return
    setBusy(true)
    setActionError(null)
    try {
      const message = await onUndo(current.id)
      if (message) setActionError(message)
      else setClarify(false)
    } finally {
      setBusy(false)
    }
  }

  function toggleCover(key: string) {
    setSelected((items) => (items.includes(key) ? items.filter((item) => item !== key) : [...items, key]))
  }

  return (
    <div className="dues-response">
      <p className="fine-print">
        Balance {formatCents(balanceCents)}. Paid and Need clarification do not change this number.
      </p>
      {current?.actorName && current.actedBy && current.actedBy !== current.profileId ? (
        <p className="fine-print">Marked by {current.actorName}.</p>
      ) : null}
      {current?.kind === 'paid' ? <p className="dues-response-status">{paidWaitingText(current.updatedAt)}</p> : null}
      {current?.kind === 'clarification' ? (
        <p className="dues-response-status">{clarificationWaitingText(current.updatedAt)}</p>
      ) : null}
      {current?.kind === 'clarification' && current.note ? <p>{current.note}</p> : null}
      {current?.kind === 'clarification' && current.covers.length > 0 ? (
        <p className="fine-print">About {coverSummary(current.covers)}</p>
      ) : null}
      {outcome ? <p className="fine-print">{outcome}</p> : null}
      {unavailable ? <p className="fine-print">{unavailableMessage}</p> : null}
      {error ? (
        <p className="banner banner-error" role="alert">
          {error}
        </p>
      ) : null}
      {actionError ? (
        <p className="banner banner-error" role="alert">
          {actionError}
        </p>
      ) : null}
      {!ready && !unavailable ? <p className="empty-copy">Loading your response…</p> : null}
      {canAct && !unavailable ? (
        <div className="dues-response-actions">
          <button type="button" className="button button-gold" onClick={() => void markPaid()} disabled={busy}>
            {busy && !clarify ? 'Saving…' : 'Paid'}
          </button>
          <button
            type="button"
            className="button button-quiet"
            onClick={() => {
              setClarify(true)
              setFormError(null)
            }}
            disabled={busy}
          >
            Need clarification
          </button>
          {current ? (
            <button type="button" className="button button-quiet" onClick={() => void undo()} disabled={busy}>
              Undo
            </button>
          ) : null}
        </div>
      ) : null}
      {clarify && canAct ? (
        <form className="composer" onSubmit={(event) => void onSubmit(event)}>
          <label htmlFor={`${fieldId}-note`}>What looks wrong?</label>
          <textarea
            id={`${fieldId}-note`}
            className="note-field"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={500}
            rows={2}
            placeholder="Optional"
          />
          {choices.length > 0 ? (
            <fieldset className="cover-picks">
              <legend>Which line</legend>
              <p className="fine-print">Optional.</p>
              <ul className="pick-list">
                {choices.map((choice) => (
                  <li key={choice.key} className="pick-row">
                    <label className="choice">
                      <input
                        type="checkbox"
                        checked={selected.includes(choice.key)}
                        onChange={() => toggleCover(choice.key)}
                      />
                      <span>{choice.label}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          ) : null}
          {formError ? (
            <p className="banner banner-error" role="alert">
              {formError}
            </p>
          ) : null}
          <div className="composer-row">
            <button type="button" className="button button-quiet" onClick={() => setClarify(false)} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className="button button-gold" disabled={busy}>
              {busy ? 'Sending…' : 'Send clarification'}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  )
}
