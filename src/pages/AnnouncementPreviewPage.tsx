import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { AuthContext, type AuthValue } from '../auth/auth-context.ts'
import { AnnouncementBoard } from '../components/AnnouncementBoard.tsx'
import { AnnouncementForm } from '../components/AnnouncementForm.tsx'
import { RoleNote } from '../components/RoleNote.tsx'
import { Shell } from '../components/Shell.tsx'
import type { Announcement, ClubRole } from '../lib/types.ts'

const PREVIEW_NOW = new Date('2026-12-05T20:00:00Z')

function requestedRole(params: URLSearchParams): ClubRole {
  const stored = import.meta.env.DEV ? sessionStorage.getItem('cheetahs.navpreview') : null
  const requested = params.get('as') ?? stored
  if (requested === 'admin' || requested === 'captain') return requested
  return 'player'
}

function previewAuth(role: ClubRole): AuthValue {
  const profile = {
    id: 'preview-member',
    full_name: 'Club member',
    role,
    access_status: 'active' as const,
  }
  return {
    session: { user: { id: profile.id, email: 'member@cheetahs.club' } } as AuthValue['session'],
    profile,
    accountProfile: profile,
    authReady: true,
    profileReady: true,
    profileError: null,
    canSwitchRole: false,
    viewRole: null,
    setViewRole: () => undefined,
    passwordRecovery: false,
    acknowledgeRecovery: () => undefined,
    signIn: async () => null,
    signOut: async () => undefined,
    googleGateReady: true,
    markGoogleReady: () => undefined,
    reloadProfile: async () => undefined,
  }
}

function note(
  id: string,
  title: string,
  createdAt: string,
  patch: Partial<Announcement> = {},
): Announcement {
  return {
    id,
    title,
    body: 'Meet at the ground. The side for this match is posted here.',
    author_id: 'captain-1',
    created_by: 'captain-1',
    pinned: false,
    relevant_until: null,
    created_at: createdAt,
    updated_at: createdAt,
    ...patch,
  }
}

const PREVIEW_ROWS: Announcement[] = [
  note('dec-6', 'CHEETAHS GAMMA – PLAYING XI FOR SUNDAY, DEC 6th 2026!', '2026-12-05T20:00:00Z', {
    pinned: true,
    body: 'Sunday side. Arrive early and check the ground.',
  }),
  note('nov-22', 'CHEETAHS GAMMA – PLAYING XI FOR SUNDAY, NOV 22nd 2026!', '2026-11-21T22:00:00Z'),
  note('nov-21', 'Cheetahs Alpha – Playing XI for Saturday, Nov 21st 2026!', '2026-11-21T18:00:00Z'),
  note('nov-14-beta', 'Cheetahs Beta – Playing XI for Saturday, Nov 14th 2026!', '2026-11-13T21:00:00Z'),
  note('nov-14-alpha', 'Cheetahs Alpha – Playing XI for Saturday, Nov 14th 2026!', '2026-11-13T18:00:00Z'),
  note('nov-8-gamma', 'CHEETAHS GAMMA – PLAYING XI FOR SUNDAY, NOV 8TH 2026!', '2026-11-07T20:00:00Z'),
  note(
    'nov-8-alpha',
    'Alpha - Playing XI for Sunday 8:45 AM game vs Tracy Centurions on Nov 8, 2026 @ Birch Grove',
    '2026-11-06T22:00:00Z',
  ),
  note('nov-7', 'Cheetahs Beta – Playing XI for Saturday, Nov 7th 2026!', '2026-11-06T20:00:00Z'),
  note('umpiring', 'Umpiring Certification NCCA', '2026-11-06T16:00:00Z', {
    body: 'Sessions on Nov 13, 2026 and Nov 15th 2026.',
  }),
]

export function AnnouncementPreviewFrame() {
  const [params] = useSearchParams()
  const role = requestedRole(params)
  const auth = useMemo(() => previewAuth(role), [role])
  return (
    <AuthContext.Provider value={auth}>
      <Shell />
    </AuthContext.Provider>
  )
}

export function AnnouncementPreviewPage() {
  const [params] = useSearchParams()
  const staff = requestedRole(params) !== 'player'
  const [editing, setEditing] = useState<Announcement | null>(null)

  return (
    <div className="page">
      <header className="page-intro">
        <p className="kicker">Club board</p>
        <h1>Announcements</h1>
        <p className="lede">
          Club-wide notes from captains and admins. The board opens on what is still useful. Older notes stay available
          when you ask for them.
        </p>
      </header>
      <RoleNote ready restricted={!staff}>
        Captains and admins post announcements. You can edit or delete a note you posted.
      </RoleNote>
      <div className="desk-split">
        {staff || editing ? (
          <AnnouncementForm
            key={editing?.id ?? 'new'}
            initial={editing}
            showRelevantUntil
            onSaved={() => setEditing(null)}
            onCancel={() => setEditing(null)}
          />
        ) : null}
        <AnnouncementBoard
          rows={PREVIEW_ROWS}
          error={null}
          now={PREVIEW_NOW}
          canEdit={() => staff}
          pendingId={null}
          onTogglePin={() => undefined}
          onEdit={setEditing}
          onDelete={() => undefined}
        />
      </div>
    </div>
  )
}
