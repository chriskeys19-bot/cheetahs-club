import { useId, useState, type FormEvent } from 'react'
import { formatDateOnly } from '../lib/format.ts'
import { centsToDollarInput, formatCents } from '../lib/money.ts'
import {
  choicesWithSaved,
  comparePaymentReports,
  coverSummary,
  isPaymentMethod,
  paymentMethodLabel,
  reportStatusClass,
  reportStatusLabel,
  selectedCoverKeys,
  validatePaymentReportDraft,
  PAYMENT_METHODS,
  type CoverChoice,
  type PaymentMethod,
  type PaymentReport,
  type PaymentReportDraft,
} from '../lib/paymentReports.ts'

export function LoggedPayments({
  reports,
  ready,
  unavailable,
  unavailableMessage,
  error,
  canEdit,
  owedCents,
  memo,
  choices,
  today,
  onSave,
  onDelete,
}: {
  reports: PaymentReport[]
  ready: boolean
  unavailable: boolean
  unavailableMessage: string
  error: string | null
  canEdit: boolean
  owedCents: number
  memo: string
  choices: CoverChoice[]
  today: string
  onSave: (draft: PaymentReportDraft, id: string | null) => Promise<string | null>
  onDelete: (id: string) => Promise<string | null>
}) {
  const fieldId = useId()
  const [open, setOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [amount, setAmount] = useState('')
  const [paidOn, setPaidOn] = useState(today)
  const [method, setMethod] = useState<PaymentMethod>('zelle')
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const [memoValue, setMemoValue] = useState(memo)
  const [selected, setSelected] = useState<string[]>([])
  const [formChoices, setFormChoices] = useState<CoverChoice[]>(choices)
  const [formError, setFormError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function beginCreate() {
    setEditingId(null)
    setAmount(owedCents > 0 ? centsToDollarInput(owedCents) : '')
    setPaidOn(today)
    setMethod('zelle')
    setReference('')
    setNote('')
    setMemoValue(memo)
    setSelected([])
    setFormChoices(choices)
    setFormError(null)
    setActionError(null)
    setOpen(true)
  }

  function beginEdit(row: PaymentReport) {
    const nextChoices = choicesWithSaved(choices, row.covers)
    setEditingId(row.id)
    setAmount(centsToDollarInput(row.amount))
    setPaidOn(row.paidOn)
    setMethod(row.method)
    setReference(row.reference ?? '')
    setNote(row.note ?? '')
    setMemoValue(row.memo ?? memo)
    setFormChoices(nextChoices)
    setSelected(selectedCoverKeys(row.covers, nextChoices))
    setFormError(null)
    setActionError(null)
    setOpen(true)
  }

  function toggleCover(key: string) {
    setSelected((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]))
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const result = validatePaymentReportDraft({
      amount,
      paidOn,
      method,
      reference,
      note,
      memo: memoValue,
      selectedKeys: selected,
      choices: formChoices,
      today,
    })
    if (!result.ok) {
      setFormError(result.error)
      return
    }
    setBusy(true)
    setFormError(null)
    try {
      const message = await onSave(result.draft, editingId)
      if (message) {
        setFormError(message)
        return
      }
      setOpen(false)
    } finally {
      setBusy(false)
    }
  }

  async function onRemove(row: PaymentReport) {
    if (!window.confirm('Delete this payment report?')) return
    setBusy(true)
    setActionError(null)
    try {
      const message = await onDelete(row.id)
      if (message) {
        setActionError(message)
        return
      }
      if (editingId === row.id) setOpen(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="logged-payments">
      <div className="section-heading">
        <p className="kicker">Your payments</p>
        <h3 id="logged-payments-heading">Logged payments</h3>
      </div>
      <p className="fine-print">
        Log a payment you already sent. It shows as reported until the treasurer checks it against the Chase deposit.
        It does not change the balance above.
      </p>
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
      {canEdit && !open ? (
        <div className="card-actions">
          <button type="button" className="button button-gold" onClick={beginCreate}>
            I&apos;ve paid
          </button>
        </div>
      ) : null}
      {open ? (
        <form className="composer" onSubmit={(event) => void onSubmit(event)}>
          <p className="kicker">{editingId ? 'Edit payment' : 'Log a payment'}</p>
          <label htmlFor={`${fieldId}-amount`}>Amount (USD)</label>
          <input
            id={`${fieldId}-amount`}
            name="amount"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            required
          />
          <label htmlFor={`${fieldId}-date`}>Date paid</label>
          <input
            id={`${fieldId}-date`}
            name="paid_on"
            type="date"
            value={paidOn}
            max={today}
            onChange={(event) => setPaidOn(event.target.value)}
            required
          />
          <label htmlFor={`${fieldId}-method`}>Method</label>
          <select
            id={`${fieldId}-method`}
            name="method"
            value={method}
            onChange={(event) => {
              if (isPaymentMethod(event.target.value)) setMethod(event.target.value)
            }}
          >
            {PAYMENT_METHODS.map((item) => (
              <option key={item} value={item}>
                {paymentMethodLabel(item)}
              </option>
            ))}
          </select>
          <label htmlFor={`${fieldId}-reference`}>Reference / confirmation number</label>
          <input
            id={`${fieldId}-reference`}
            name="reference"
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            maxLength={80}
            placeholder="Optional"
          />
          <label htmlFor={`${fieldId}-memo`}>Zelle memo</label>
          <input
            id={`${fieldId}-memo`}
            name="memo"
            value={memoValue}
            onChange={(event) => setMemoValue(event.target.value)}
            maxLength={80}
          />
          <p className="fine-print">Use this memo on the Zelle payment so the deposit can be matched.</p>
          <label htmlFor={`${fieldId}-note`}>Note</label>
          <textarea
            id={`${fieldId}-note`}
            className="note-field"
            name="note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={500}
            rows={2}
          />
          {formChoices.length > 0 ? (
            <fieldset className="cover-picks">
              <legend>Applies to</legend>
              <p className="fine-print">Optional. Leave this blank if the payment is not for one line.</p>
              <ul className="pick-list">
                {formChoices.map((choice) => (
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
            <button type="button" className="button button-quiet" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className="button button-gold" disabled={busy}>
              {busy ? 'Saving…' : editingId ? 'Save changes' : 'Log payment'}
            </button>
          </div>
        </form>
      ) : null}
      {!ready && !unavailable ? <p className="empty-copy">Loading your payment reports…</p> : null}
      {ready && !unavailable && reports.length === 0 ? (
        <p className="empty-copy">
          {canEdit
            ? 'You have not logged a payment yet. The balance above stays the sheet total.'
            : 'No logged payments for this member.'}
        </p>
      ) : null}
      {reports.length > 0 ? (
        <ul className="card-list">
          {reports.slice().sort(comparePaymentReports).map((row) => {
            const covers = coverSummary(row.covers)
            return (
              <li key={row.id} className="info-card">
                <div className="tag-row">
                  <span className={reportStatusClass(row.status)}>{reportStatusLabel(row.status)}</span>
                  <span className="tag">{paymentMethodLabel(row.method)}</span>
                </div>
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
                {row.status === 'reported' ? <p className="fine-print">Awaiting confirmation.</p> : null}
                {row.status === 'confirmed' ? (
                  <p className="fine-print">The treasurer matched a deposit. The sheet balance is unchanged until the club sheet shows it.</p>
                ) : null}
                {row.status === 'rejected' ? (
                  <p>Not found{row.rejectionReason ? `: ${row.rejectionReason}` : '.'}</p>
                ) : null}
                {canEdit && row.status === 'reported' ? (
                  <div className="card-actions">
                    <button type="button" className="button button-quiet" onClick={() => beginEdit(row)} disabled={busy}>
                      Edit
                    </button>
                    <button type="button" className="button button-quiet" onClick={() => void onRemove(row)} disabled={busy}>
                      Delete
                    </button>
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}
