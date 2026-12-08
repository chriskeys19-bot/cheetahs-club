import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router'
import { AuthProvider } from './auth/AuthProvider.tsx'
import { useAuth } from './auth/useAuth.ts'
import { QuoteLoginListener } from './components/QuoteLoginListener.tsx'
import { RequireAuth } from './components/RequireAuth.tsx'
import { Shell } from './components/Shell.tsx'
import { supabase } from './lib/supabase.ts'
import { ActivitiesPage } from './pages/ActivitiesPage.tsx'
import { AdminPage } from './pages/AdminPage.tsx'
import { AnnouncementPreviewFrame, AnnouncementPreviewPage } from './pages/AnnouncementPreviewPage.tsx'
import { AnnouncementsPage } from './pages/AnnouncementsPage.tsx'
import { FeedbackPage } from './pages/FeedbackPage.tsx'
import { DuesPage } from './pages/DuesPage.tsx'
import { PaymentReportsPreviewPage } from './pages/PaymentReportsPreviewPage.tsx'
import { SheetDuesPreviewPage } from './pages/SheetDuesPreviewPage.tsx'
import { HomePage } from './pages/HomePage.tsx'
import { MembersPage } from './pages/MembersPage.tsx'
import { ProfilePage } from './pages/ProfilePage.tsx'
import { InvitesPage } from './pages/InvitesPage.tsx'
import { AuthCallbackPage } from './pages/AuthCallbackPage.tsx'
import { AccessPage } from './pages/AccessPage.tsx'
import { JoinPage } from './pages/JoinPage.tsx'
import { SignupPage } from './pages/SignupPage.tsx'
import { LoginPage } from './pages/LoginPage.tsx'
import { ResetPasswordPage } from './pages/ResetPasswordPage.tsx'
import { PollsPage } from './pages/PollsPage.tsx'
import { SchedulesPage } from './pages/SchedulesPage.tsx'
import { GameCardPreviewPage } from './pages/GameCardPreviewPage.tsx'
import { ClubMemberPreviewPage } from './pages/ClubMemberPreviewPage.tsx'
import { GuardianPreviewPage } from './pages/GuardianPreviewPage.tsx'
import { StreamPreviewPage } from './pages/StreamPreviewPage.tsx'
import { StreamsPage } from './pages/StreamsPage.tsx'
import { SetupNotice } from './pages/SetupNotice.tsx'

// Dev-only. `?navpreview=1` renders the clubhouse shell on the real paths so the
// mobile tabs can be checked without a signed-in session. A reload without the
// query returns to the normal app.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  const params = new URLSearchParams(window.location.search)
  if (params.has('navpreview')) {
    const role = params.get('as')
    sessionStorage.setItem('cheetahs.navpreview', role === 'admin' || role === 'captain' ? role : 'player')
  } else {
    sessionStorage.removeItem('cheetahs.navpreview')
  }
}

function devNavPreview(): boolean {
  return import.meta.env.DEV && sessionStorage.getItem('cheetahs.navpreview') !== null
}

function SendRecoveryToReset() {
  const { authReady, passwordRecovery } = useAuth()
  const location = useLocation()
  if (!authReady || !passwordRecovery) return null
  if (
    location.pathname === '/reset-password' ||
    location.pathname === '/login' ||
    location.pathname === '/auth/callback'
  ) {
    return null
  }
  return <Navigate to="/reset-password" replace />
}

export default function App() {
  if (devNavPreview()) {
    return (
      <BrowserRouter>
        <Routes>
          <Route element={<AnnouncementPreviewFrame />}>
            <Route path="*" element={<AnnouncementPreviewPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    )
  }

  if (
    import.meta.env.DEV &&
    (window.location.pathname.startsWith('/dev/stream-states') ||
      window.location.pathname.startsWith('/dev/game-cards') ||
      window.location.pathname.startsWith('/dev/sheet-dues') ||
      window.location.pathname.startsWith('/dev/payment-reports') ||
      window.location.pathname.startsWith('/dev/guardians') ||
      window.location.pathname.startsWith('/dev/club-member'))
  ) {
    return (
      <BrowserRouter>
        <Routes>
          <Route path="/dev/stream-states" element={<StreamPreviewPage />} />
          <Route path="/dev/game-cards" element={<GameCardPreviewPage />} />
          <Route path="/dev/sheet-dues" element={<SheetDuesPreviewPage />} />
          <Route path="/dev/payment-reports" element={<PaymentReportsPreviewPage />} />
          <Route path="/dev/guardians" element={<GuardianPreviewPage />} />
          <Route path="/dev/club-member" element={<ClubMemberPreviewPage />} />
        </Routes>
      </BrowserRouter>
    )
  }

  if (!supabase) return <SetupNotice />

  return (
    <AuthProvider>
      <QuoteLoginListener />
      <BrowserRouter>
        <SendRecoveryToReset />
        <Routes>
          {import.meta.env.DEV ? <Route path="/dev/stream-states" element={<StreamPreviewPage />} /> : null}
          {import.meta.env.DEV ? <Route path="/dev/game-cards" element={<GameCardPreviewPage />} /> : null}
          {import.meta.env.DEV ? <Route path="/dev/sheet-dues" element={<SheetDuesPreviewPage />} /> : null}
          {import.meta.env.DEV ? <Route path="/dev/payment-reports" element={<PaymentReportsPreviewPage />} /> : null}
          {import.meta.env.DEV ? <Route path="/dev/guardians" element={<GuardianPreviewPage />} /> : null}
          {import.meta.env.DEV ? <Route path="/dev/club-member" element={<ClubMemberPreviewPage />} /> : null}
          {import.meta.env.DEV ? (
            <Route element={<AnnouncementPreviewFrame />}>
              <Route path="/dev/announcements" element={<AnnouncementPreviewPage />} />
            </Route>
          ) : null}
          <Route path="/login" element={<LoginPage />} />
          <Route path="/auth/callback" element={<AuthCallbackPage />} />
          <Route path="/join/:token" element={<JoinPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route element={<RequireAuth />}>
            <Route element={<Shell />}>
              <Route path="/" element={<HomePage />} />
              <Route path="/invites" element={<InvitesPage />} />
              <Route path="/access" element={<AccessPage />} />
              <Route path="/announcements" element={<AnnouncementsPage />} />
              <Route path="/activities" element={<ActivitiesPage />} />
              <Route path="/schedules" element={<SchedulesPage />} />
              <Route path="/streams" element={<StreamsPage />} />
              <Route path="/polls" element={<PollsPage />} />
              <Route path="/dues" element={<DuesPage />} />
              <Route path="/dues/:memberId" element={<DuesPage />} />
              <Route path="/feedback" element={<FeedbackPage />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route path="/admin" element={<AdminPage />} />
              <Route path="/admin/members" element={<MembersPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
