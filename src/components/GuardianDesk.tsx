import { useEffect, useId, useState } from 'react'
import { loadTeams } from '../lib/teams.ts'
import {
  guardianUnavailableMessage,
  relationshipLabel,
  type ChosenPlayer,
  type LinkRelationship,
} from '../lib/guardians.ts'
import {
  createManagedPlayer,
  decideGuardianLink,
  loadGuardianDesk,
  searchMembersForGuardian,
  staffLinkGuardian,
  unlinkGuardian,
  type DeskLink,
  type GuardianDesk as Desk,
  type MemberHit,
} from '../lib/guardianStore.ts'
import type { Team } from '../lib/types.ts'
import { PlayerPicker } from './PlayerPicker.tsx'

export function GuardianDesk({
  isAdmin,
  preset,
  onChanged,
  previewDesk = null,
}: {
  isAdmin: boolean
  preset?: { guardian: MemberHit | null; player: ChosenPlayer | null } | null
  onChanged?: () => void
  previewDesk?: Desk | null
}) {
  const [teams, setTeams] = useState<Team[]>([])
  const [desk, setDesk] = useState<Desk | null>(previewDesk)
  const [unavailable, setUnavailable] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [token, setToken] = useState(0)

  useEffect(() => {
    if (!isAdmin) return
    let cancelled = false
    loadTeams().then(({ teams: next }) => {
      if (!cancelled) setTeams(next)
    })
    return () => {
      cancelled = true
    }
  }, [isAdmin])

  useEffect(() => {
    if (previewDesk) return
    let cancelled = false
    loadGuardianDesk().then((result) => {
      if (cancelled) return
      setDesk(result.desk)
      setUnavailable(result.unavailable)
      setError(result.error)
    })
    return () => {
      cancelled = true
    }
  }, [token, previewDesk])

  function refresh(message: string | null) {
    setNotice(message)
    setToken((value) => value + 1)
  }

  async function onDecide(link: DeskLink, approve: boolean) {
    setBusyId(link.id)
    setError(null)
    const message = await decideGuardianLink(link.id, approve)
    setBusyId(null)
    if (message) {
      setError(message)
      return
    }
    refresh(approve ? `${link.guardianName} can now view ${link.playerName}.` : 'Link declined.')
    onChanged?.()
  }

  async function onUnlink(link: DeskLink) {
    if (!window.confirm(`Remove ${link.guardianName} as a parent of ${link.playerName}?`)) return
    setBusyId(link.id)
    setError(null)
    const message = await unlinkGuardian(link.id)
    setBusyId(null)
    if (message) {
      setError(message)
      return
    }
    refresh('Link removed.')
    onChanged?.()
  }

  return (
    <section className="panel" aria-labelledby="parents-heading">
      <div className="section-heading">
        <p className="kicker">Parents</p>
        <h2 id="parents-heading">Parent links</h2>
      </div>
      <p className="lede">
        {isAdmin
          ? 'Approve a parent, or link someone who already has an account. Captains of the player’s side can do the same.'
          : 'You can approve and link parents for players on a side you captain.'}
      </p>
      {unavailable ? (
        <p className="banner banner-error" role="alert">
          {guardianUnavailableMessage()}
        </p>
      ) : null}
      {error ? (
        <p className="banner banner-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? <p className="banner">{notice}</p> : null}
      <h3>Waiting for approval</h3>
      {desk && desk.pending.length === 0 ? <p className="empty-copy">No parent links are waiting.</p> : null}
      {desk && desk.pending.length > 0 ? (
        <ul className="card-list">
          {desk.pending.map((link) => (
            <li key={link.id} className="info-card member-card">
              <p className="team-name">
                {link.guardianName} → {link.playerName}
              </p>
              <p className="fine-print">
                {relationshipLabel(link.relationship)}
                {link.playerTeams.length > 0 ? ` · ${link.playerTeams.join(', ')}` : ''}
              </p>
              <span className="tag tag-gold">Pending approval</span>
              <div className="card-actions">
                <button
                  type="button"
                  className="button button-gold"
                  disabled={busyId === link.id}
                  onClick={() => void onDecide(link, true)}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="button button-quiet"
                  disabled={busyId === link.id}
                  onClick={() => void onDecide(link, false)}
                >
                  Reject
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      <LinkParentForm
        key={`${preset?.guardian?.id ?? ''}-${preset?.player?.id ?? ''}`}
        disabled={unavailable}
        initialGuardian={preset?.guardian ?? null}
        initialPlayer={preset?.player ?? null}
        onSaved={(message) => {
          refresh(message)
          onChanged?.()
        }}
      />
      {isAdmin ? (
        <ManagedPlayerForm
          teams={teams}
          disabled={unavailable}
          onSaved={(message) => {
            refresh(message)
            onChanged?.()
          }}
        />
      ) : null}
      <h3>Approved parents</h3>
      {desk && desk.links.length === 0 ? <p className="empty-copy">No approved parent links yet.</p> : null}
      {desk && desk.links.length > 0 ? (
        <ul className="card-list">
          {desk.links.map((link) => (
            <li key={link.id} className="info-card">
              <p className="team-name">{link.playerName}</p>
              <p className="fine-print">
                {relationshipLabel(link.relationship)}: {link.guardianName}
                {link.playerCode ? ` · Code ${link.playerCode}` : ''}
              </p>
              <button type="button" className="button button-quiet" disabled={busyId === link.id} onClick={() => void onUnlink(link)}>
                Unlink
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}

function LinkParentForm({
  disabled,
  onSaved,
  initialGuardian,
  initialPlayer,
}: {
  disabled: boolean
  onSaved: (message: string) => void
  initialGuardian: MemberHit | null
  initialPlayer: ChosenPlayer | null
}) {
  const memberId = useId()
  const [memberQuery, setMemberQuery] = useState('')
  const [members, setMembers] = useState<MemberHit[]>([])
  const [guardian, setGuardian] = useState<MemberHit | null>(initialGuardian)
  const [players, setPlayers] = useState<ChosenPlayer[]>(initialPlayer ? [initialPlayer] : [])
  const [relationship, setRelationship] = useState<LinkRelationship>('parent')
  const [removePlayer, setRemovePlayer] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onFindMember() {
    setBusy(true)
    setError(null)
    const result = await searchMembersForGuardian(memberQuery)
    setBusy(false)
    setMembers(result.rows)
    if (result.error) setError(result.error)
    else if (result.rows.length === 0) setError('No member matched that name.')
  }

  async function onSave() {
    if (!guardian) {
      setError('Choose the member who will be the parent.')
      return
    }
    if (players.length < 1) {
      setError('Choose at least one player.')
      return
    }
    if (removePlayer) {
      const confirmed = window.confirm(
        `Remove the player flag for ${guardian.fullName}? They drop out of playing XIs, dues, and Splitwise, and come off every side. Leave this off if they also play.`,
      )
      if (!confirmed) return
    }
    setBusy(true)
    setError(null)
    for (const player of players) {
      const message = await staffLinkGuardian({
        guardianId: guardian.id,
        playerId: player.id,
        relationship,
        removePlayer,
      })
      if (message) {
        setError(message)
        setBusy(false)
        return
      }
    }
    setGuardian(null)
    setPlayers([])
    setMembers([])
    setMemberQuery('')
    setRemovePlayer(false)
    setBusy(false)
    onSaved(`${guardian.fullName} is linked. The link is already approved.`)
  }

  return (
    <form
      className="stack-form"
      onSubmit={(event) => {
        event.preventDefault()
        void onSave()
      }}
    >
      <h3>Link as parent of…</h3>
      <p className="fine-print">
        Pick someone who already signed in, then the player. This is approved immediately. The player flag stays unless
        you remove it below.
      </p>
      <label htmlFor={memberId}>Existing member</label>
      <div className="search-control">
        <input
          id={memberId}
          type="search"
          value={memberQuery}
          placeholder="Name"
          autoComplete="off"
          onChange={(event) => setMemberQuery(event.target.value)}
        />
        <button type="button" className="button button-quiet" disabled={disabled || busy} onClick={() => void onFindMember()}>
          Find
        </button>
      </div>
      {members.length > 0 ? (
        <ul className="picker-hits">
          {members.map((member) => (
            <li key={member.id}>
              <button
                type="button"
                className={guardian?.id === member.id ? 'picker-hit picker-hit-selected' : 'picker-hit'}
                onClick={() => setGuardian(member)}
              >
                <span>{member.fullName}</span>
                <span className="fine-print">
                  {member.email ? `${member.email} · ` : ''}
                  {member.isPlayer ? 'Player' : 'Parent only'}
                  {member.isGuardian ? ' · Already a parent' : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {guardian ? <p className="fine-print">Parent account: {guardian.fullName}</p> : null}
      <PlayerPicker
        players={players}
        onChange={setPlayers}
        relationship={relationship}
        onRelationship={setRelationship}
        scoped
        disabled={disabled || busy}
      />
      <label className="choice">
        <input
          type="checkbox"
          checked={removePlayer}
          onChange={(event) => setRemovePlayer(event.target.checked)}
        />
        <span>Remove the player flag</span>
      </label>
      {removePlayer ? (
        <p className="banner banner-error" role="status">
          This drops them out of playing XIs, dues, and Splitwise, and takes them off every side. Leave it off if they
          also play. Captains and admins cannot lose the player flag.
        </p>
      ) : (
        <p className="fine-print">Leave this off to keep them as a player who also has a child in the app.</p>
      )}
      {error ? (
        <p className="banner banner-error" role="alert">
          {error}
        </p>
      ) : null}
      <button type="submit" className="button button-gold" disabled={disabled || busy}>
        {busy ? 'Saving…' : 'Link and approve'}
      </button>
    </form>
  )
}

function ManagedPlayerForm({
  teams,
  disabled,
  onSaved,
}: {
  teams: Team[]
  disabled: boolean
  onSaved: (message: string) => void
}) {
  const nameId = useId()
  const [name, setName] = useState('')
  const [teamIds, setTeamIds] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSubmit() {
    setBusy(true)
    setError(null)
    const result = await createManagedPlayer({ fullName: name.trim(), teamIds })
    setBusy(false)
    if (result.error || !result.id) {
      setError(result.error ?? 'The player could not be saved.')
      return
    }
    setName('')
    setTeamIds([])
    onSaved(`${name.trim()} is on the roster${result.playerCode ? ` with code ${result.playerCode}` : ''}. No login was created.`)
  }

  return (
    <form
      className="stack-form"
      onSubmit={(event) => {
        event.preventDefault()
        void onSubmit()
      }}
    >
      <h3>Player without a login</h3>
      <p className="fine-print">For a younger player. A parent can be their only account. They still match dues and appear on a side.</p>
      <label htmlFor={nameId}>Player name</label>
      <input id={nameId} value={name} maxLength={80} onChange={(event) => setName(event.target.value)} required />
      <fieldset className="choice-list">
        <legend>Sides</legend>
        {teams.map((team) => (
          <label key={team.id} className="choice">
            <input
              type="checkbox"
              checked={teamIds.includes(team.id)}
              onChange={() =>
                setTeamIds((current) =>
                  current.includes(team.id) ? current.filter((id) => id !== team.id) : [...current, team.id],
                )
              }
            />
            <span>{team.name}</span>
          </label>
        ))}
      </fieldset>
      {error ? (
        <p className="banner banner-error" role="alert">
          {error}
        </p>
      ) : null}
      <button type="submit" className="button button-gold" disabled={disabled || busy}>
        {busy ? 'Saving…' : 'Create player profile'}
      </button>
    </form>
  )
}
