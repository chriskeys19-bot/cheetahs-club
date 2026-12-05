import { useId, useState } from 'react'
import { normalizePlayerCode, relationshipLabel, type ChosenPlayer, type LinkRelationship } from '../lib/guardians.ts'
import { searchPlayers } from '../lib/guardianStore.ts'

export function PlayerPicker({
  players,
  onChange,
  relationship,
  onRelationship,
  scoped = false,
  disabled = false,
}: {
  players: ChosenPlayer[]
  onChange: (players: ChosenPlayer[]) => void
  relationship: LinkRelationship
  onRelationship: (value: LinkRelationship) => void
  scoped?: boolean
  disabled?: boolean
}) {
  const searchId = useId()
  const codeId = useId()
  const relationId = useId()
  const [query, setQuery] = useState('')
  const [code, setCode] = useState('')
  const [hits, setHits] = useState<ChosenPlayer[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function add(player: ChosenPlayer) {
    if (players.some((item) => item.id === player.id)) return
    onChange([...players, player])
    setQuery('')
    setCode('')
    setHits([])
    setError(null)
  }

  async function onSearch() {
    const needle = query.trim()
    if (needle.length < 2) {
      setError('Type at least two letters of the player’s name.')
      setHits([])
      return
    }
    setBusy(true)
    setError(null)
    const result = await searchPlayers(needle, scoped)
    setBusy(false)
    if (result.error) {
      setError(result.error)
      setHits([])
      return
    }
    setHits(result.rows.filter((row) => !players.some((item) => item.id === row.id)))
    if (result.rows.length === 0) setError('No player matched that name.')
  }

  async function onCode() {
    const parsed = normalizePlayerCode(code)
    if (!parsed) {
      setError('A player code is 6 letters or numbers, with no 0, 1, I, or O.')
      return
    }
    setBusy(true)
    setError(null)
    const result = await searchPlayers(parsed, scoped)
    setBusy(false)
    const match = result.rows[0]
    if (result.error || !match) {
      setError(result.error ?? 'No player has that code.')
      return
    }
    add(match)
  }

  return (
    <div className="player-picker">
      <label htmlFor={relationId}>Relationship</label>
      <select
        id={relationId}
        value={relationship}
        disabled={disabled}
        onChange={(event) => onRelationship(event.target.value === 'guardian' ? 'guardian' : 'parent')}
      >
        <option value="parent">Parent</option>
        <option value="guardian">Guardian</option>
      </select>
      <label htmlFor={searchId}>Search players by name</label>
      <div className="search-control">
        <input
          id={searchId}
          type="search"
          value={query}
          disabled={disabled}
          placeholder="Name"
          autoComplete="off"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              void onSearch()
            }
          }}
        />
        <button type="button" className="button button-quiet" disabled={disabled || busy} onClick={() => void onSearch()}>
          Search
        </button>
      </div>
      {hits.length > 0 ? (
        <ul className="picker-hits">
          {hits.map((player) => (
            <li key={player.id}>
              <button type="button" className="picker-hit" disabled={disabled} onClick={() => add(player)}>
                <span>{player.fullName}</span>
                {player.teamNames.length > 0 ? <span className="fine-print">{player.teamNames.join(', ')}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <label htmlFor={codeId}>Or enter their player code</label>
      <div className="search-control">
        <input
          id={codeId}
          value={code}
          disabled={disabled}
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="off"
          maxLength={8}
          placeholder="AB23CD"
          onChange={(event) => setCode(event.target.value.toUpperCase())}
        />
        <button type="button" className="button button-quiet" disabled={disabled || busy} onClick={() => void onCode()}>
          Add
        </button>
      </div>
      {error ? (
        <p className="banner banner-error" role="alert">
          {error}
        </p>
      ) : null}
      {players.length > 0 ? (
        <ul className="picker-chosen">
          {players.map((player) => (
            <li key={player.id}>
              <span>
                {player.fullName}
                {player.teamNames.length > 0 ? ` · ${player.teamNames.join(', ')}` : ''} · {relationshipLabel(relationship)}
              </span>
              <button
                type="button"
                className="button button-quiet"
                disabled={disabled}
                onClick={() => onChange(players.filter((item) => item.id !== player.id))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="fine-print">Add each child. A captain approves the link before you can see their dues and schedule.</p>
      )}
    </div>
  )
}
