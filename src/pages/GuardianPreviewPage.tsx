import { useState } from 'react'
import { ChildSwitcher } from '../components/ChildSwitcher.tsx'
import { ClubScopeSwitcher } from '../components/ClubScopeSwitcher.tsx'
import { Crest } from '../components/Crest.tsx'
import { DuesBalanceActions } from '../components/DuesBalanceActions.tsx'
import { GuardianDesk } from '../components/GuardianDesk.tsx'
import type { PlayerResponse } from '../lib/duesResponses.ts'
import type { GuardianDesk as Desk } from '../lib/guardianStore.ts'

const CHILD = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const PARENT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

const desk: Desk = {
  pending: [
    {
      id: 'pending-1',
      guardianId: PARENT,
      guardianName: 'Priya Shah',
      playerId: CHILD,
      playerName: 'Asha Shah',
      relationship: 'parent',
      status: 'pending',
      requestedAt: '2026-12-05T18:00:00Z',
      playerTeams: ['Cheetahs Gamma'],
      playerCode: 'K7NP2Q',
    },
  ],
  links: [
    {
      id: 'link-1',
      guardianId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      guardianName: 'Ben Thomas',
      playerId: CHILD,
      playerName: 'Asha Shah',
      relationship: 'parent',
      status: 'approved',
      requestedAt: '2026-11-02T18:00:00Z',
      playerTeams: ['Cheetahs Gamma'],
      playerCode: 'K7NP2Q',
    },
  ],
}

const response: PlayerResponse = {
  id: 'response-1',
  profileId: CHILD,
  kind: 'paid',
  status: 'open',
  balanceCents: -4500,
  note: null,
  reply: null,
  covers: [],
  createdAt: '2026-12-05T18:00:00Z',
  updatedAt: '2026-12-05T18:04:00Z',
  reviewedBy: null,
  reviewedAt: null,
  actedBy: PARENT,
  actorName: 'Priya Shah',
}

/** Dev-only render of the parent screens. The live clubhouse uses the same components. */
export function GuardianPreviewPage() {
  const [subjectId, setSubjectId] = useState(CHILD)
  const [clubWide, setClubWide] = useState(false)
  return (
    <div className="shell">
      <div className="shell-chrome">
      <header className="topbar">
        <div className="topbar-brand">
          <span className="brand">
            <Crest width={56} alt="" />
            <span className="brand-text">
              <span className="brand-kicker">Cheetahs</span>
              <span className="brand-name">Cricket Club</span>
            </span>
          </span>
        </div>
        <div className="topbar-user">
          <ChildSwitcher
            placement="header"
            subjectId={subjectId}
            options={[
              { id: PARENT, label: 'Priya Shah' },
              { id: CHILD, label: 'Asha Shah' },
            ]}
            onChange={setSubjectId}
          />
          <ClubScopeSwitcher
            placement="header"
            clubWide={clubWide}
            mineLabel="My side"
            onChange={setClubWide}
          />
          <div className="identity">
            <span className="identity-name">Priya Shah</span>
          </div>
          <span className="role-badge">Parent</span>
        </div>
      </header>
      <nav className="shell-nav" aria-label="Clubhouse">
        <ChildSwitcher
          placement="menu"
          subjectId={subjectId}
          options={[
            { id: PARENT, label: 'Priya Shah' },
            { id: CHILD, label: 'Asha Shah' },
          ]}
          onChange={setSubjectId}
        />
        <ClubScopeSwitcher placement="menu" clubWide={clubWide} mineLabel="My side" onChange={setClubWide} />
      </nav>
      </div>
      <main className="shell-main">
        <div className="page">
          <header className="page-intro">
            <p className="kicker">My dues</p>
            <h1>{subjectId === CHILD ? 'Asha Shah' : 'Priya Shah'}</h1>
            <p className="lede">
              {subjectId === CHILD
                ? 'Viewing Asha. Paid and Need clarification are saved on Asha’s row.'
                : 'Viewing yourself. Parents are not charged dues.'}
            </p>
          </header>
          {subjectId === CHILD ? (
            <section className="panel">
              <DuesBalanceActions
                responses={[response]}
                ready
                unavailable={false}
                unavailableMessage=""
                error={null}
                canAct
                balanceCents={-4500}
                choices={[]}
                onSave={async () => null}
                onUndo={async () => null}
              />
            </section>
          ) : (
            <section className="panel">
              <p>You are not on the dues sheet. Switch to Asha to mark her balance.</p>
            </section>
          )}
          <GuardianDesk isAdmin preset={null} previewDesk={desk} />
        </div>
      </main>
    </div>
  )
}
