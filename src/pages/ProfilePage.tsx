import { useState } from 'react'
import { useAuth } from '../auth/useAuth.ts'
import { PlayerPicker } from '../components/PlayerPicker.tsx'
import { useViewing } from '../components/viewing-context.ts'
import {
  guardianUnavailableMessage,
  linkStatusLabel,
  relationshipLabel,
  type ChosenPlayer,
  type LinkRelationship,
} from '../lib/guardians.ts'
import { requestGuardianLink } from '../lib/guardianStore.ts'
import { displayName } from '../lib/types.ts'

export function ProfilePage() {
  const { session, accountProfile } = useAuth()
  const viewing = useViewing()
  const overview = viewing.overview
  const [players, setPlayers] = useState<ChosenPlayer[]>([])
  const [relationship, setRelationship] = useState<LinkRelationship>('parent')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const name = displayName(accountProfile, session?.user.email)

  async function onLink() {
    if (players.length < 1) {
      setError('Choose at least one player.')
      return
    }
    setBusy(true)
    setError(null)
    setNotice(null)
    for (const player of players) {
      const message = await requestGuardianLink(player.id, relationship)
      if (message) {
        setError(message)
        setBusy(false)
        return
      }
    }
    setPlayers([])
    setNotice('Request sent. It stays pending until a captain or admin approves it.')
    setBusy(false)
    viewing.reload()
  }

  return (
    <div className="page narrow">
      <header className="page-intro">
        <p className="kicker">Your account</p>
        <h1>{name}</h1>
        <p className="lede">
          {overview?.isPlayer === false
            ? 'You are a parent or guardian. Dues, schedules, and polls follow the child you are viewing.'
            : 'You are signed in as a player. You can also link a child from here.'}
        </p>
      </header>
      {viewing.unavailable ? (
        <p className="banner banner-error" role="alert">
          {guardianUnavailableMessage()}
        </p>
      ) : null}
      {overview?.isPlayer && overview.playerCode ? (
        <section className="panel" aria-labelledby="code-heading">
          <div className="section-heading">
            <p className="kicker">Player code</p>
            <h2 id="code-heading">{overview.playerCode}</h2>
          </div>
          <p className="lede">A parent can type this code when they sign up, or from their own profile.</p>
        </section>
      ) : null}
      <section className="panel" aria-labelledby="links-heading">
        <div className="section-heading">
          <p className="kicker">Children</p>
          <h2 id="links-heading">Linked players</h2>
        </div>
        {overview && overview.links.length === 0 ? <p className="empty-copy">No children linked yet.</p> : null}
        {overview && overview.links.length > 0 ? (
          <ul className="card-list">
            {overview.links.map((link) => (
              <li key={link.id} className="info-card">
                <p className="team-name">{link.playerName}</p>
                <p className="fine-print">
                  {relationshipLabel(link.relationship)}
                  {link.teamNames.length > 0 ? ` · ${link.teamNames.join(', ')}` : ''}
                </p>
                <span className={link.status === 'approved' ? 'tag tag-navy' : 'tag tag-gold'}>
                  {linkStatusLabel(link.status)}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <h3>Link a child</h3>
        <PlayerPicker
          players={players}
          onChange={setPlayers}
          relationship={relationship}
          onRelationship={setRelationship}
          disabled={viewing.unavailable || busy}
        />
        {error ? (
          <p className="banner banner-error" role="alert">
            {error}
          </p>
        ) : null}
        {notice ? <p className="banner">{notice}</p> : null}
        <button type="button" className="button button-gold" disabled={busy || viewing.unavailable} onClick={() => void onLink()}>
          {busy ? 'Sending…' : 'Request link'}
        </button>
      </section>
    </div>
  )
}
