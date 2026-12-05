# Cheetahs Cricket Club

Clubhouse for Cheetahs Cricket Club. Members sign in with Google or with email and password, read announcements, activities, the winter schedule, and polls, check dues, and send feedback on the app. The crest in `public/crest.png` is the brand mark.

Feedback is stored in Supabase. The browser does not call Google Sheets. An Edge Function appends each new row to the club sheet. See [docs/feedback-sync.md](docs/feedback-sync.md). Winter dues are copied from a second sheet the same way. See [docs/finance-sheet.md](docs/finance-sheet.md).

## Stack

- Vite, React, TypeScript
- React Router (`/login`, `/signup`, `/auth/callback`, `/join/:token`, `/reset-password`, `/`, `/announcements`, `/activities`, `/schedules`, `/polls`, `/dues`, `/dues/:memberId`, `/feedback`, `/invites`, `/access`, `/admin`, `/admin/members`)
- Supabase Auth and Postgres (`@supabase/supabase-js`)
- Static hosting on Cloudflare Pages

The Supabase project is [https://lutcbvzunjcosncvdyke.supabase.co](https://lutcbvzunjcosncvdyke.supabase.co). Teams Alpha, Beta, and Gamma, plus `profiles` and `team_members`, are already there.

## Brand

Sampled from `public/crest.png` (region medians) and stored as CSS variables in `src/index.css`.

| Sample | Hex | Token |
| --- | --- | --- |
| Navy banner plate | `#28264C` | `--crest-navy`, `--color-primary` |
| Gold outline | `#D4A05C` | `--crest-gold`, `--color-secondary`, `--color-accent` |
| Gold outline mode | `#D8A050` | `--crest-gold-bright` |
| Cream field | `#FCF6EE` | `--crest-cream`, `--color-surface` |
| White field / letters | `#FFFFFF`, `#F9F9FE` | `--crest-white`, `--crest-letter` |
| Spot black | `#241720` | `--crest-ink`, `--color-text` |
| Fur | `#B17B4A` | `--crest-fur` |

`--color-accent-ink` (`#8E6944`) is the crest gold darkened toward the spot black so small text on cream and white clears WCAG AA. Buttons, the header, and Win chips keep the sampled gold.

## Local development

```bash
cp .env.example .env.local
```

Set both variables from the Supabase project's API settings:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY` — the anon (publishable) key

Never put the service role key in a `VITE_` variable. Vite inlines these values into the browser bundle at build time.

```bash
npm install
npm run dev
```

`/signup` is the public sign-up link. Anyone can open it, enter a name and email, pick one or more sides from the database, and add an optional note. That creates a pending access request. Until a captain or admin approves it, the account cannot read club data: row level security hides it, and the app shows a request-pending screen. Admins approve any side. Captains approve only a request that includes a side they captain, and only as a player. The role defaults to player. An admin can choose captain. Reject leaves the account pending. Captains and admins see **Access** in the nav, with a count of requests they can act on, and **Copy sign-up link** uses the site they are on.

Join links still work. `/login` has Continue with Google and email and password. A Google account with no invite, no approved access, and no sign-up choice sees **Ask your captain for an invite** and is not left signed in. A join link (`/join/:token`) can use Google or a password and still creates an active player. The Google button keeps the invite token in `localStorage` and `sessionStorage` under `cheetahs.oauth.invite` until `/auth/callback` finishes. A public Google sign-up keeps the chosen sides under `cheetahs.oauth.signup`. If the invite token is lost, a verified Google email that matches one pending invite still joins as a player on that side. Setup for Ben is in [docs/google-sign-in.md](docs/google-sign-in.md).

The app restores the session on reload and signs out from the clubhouse header. The role badge reads `public.profiles` (`admin`, `captain`, or `player`). New accounts are stored as `player`. Google name and picture are copied when they are present (`full_name` or `name`, and an https `avatar_url` or `picture`). Missing metadata does not block the profile row.

`VITE_ROLE_SWITCH_EMAILS` is an optional comma-separated allowlist. When it is unset, only `chriskeys19@gmail.com` sees **View as: Admin | Captain | Player** in the header, and in the bottom menu on a phone. The choice is stored in `localStorage` under `cheetahs.role-view`. While it differs from the saved role, a banner says which role is on screen and **Reset** clears it. Nav items, staff panels, and buttons follow that view. Feedback still records the saved role. Postgres permissions do not change: a preview cannot do anything row level security would deny. On project `lutcbvzunjcosncvdyke` that email already has a `profiles` row with role `admin`. If a profile is missing, invite the address or, as an admin in the SQL editor, set `profiles.role` to `admin` for that user id. Do not create the account from the app.

Captains and admins both open **Invites**. The nav link and the invite policies use the same staff check (`admin` or `captain`). Creating an invite stores a single-use token and emails `https://cheetahs-club.pages.dev/join/<token>` from `cheetahscc123@gmail.com` (display name Cheetahs Cricket Club). The recipient opens the link, then either continues with Google or enters a name and password. Password signup uses the `accept-invite` Edge Function. Google signup returns through `/auth/callback`, and `finish-google-signin` marks the same invite accepted, keeps `profiles.role` as `player`, and adds the invited side. `handle_new_user` still inserts the player row. The link cannot grant admin or captain. After a password signup they sign in on `/login`. Google leaves them in the clubhouse when the invite matches. If the email does not send, the invite stays and the captain can still copy the link. An email that already has an account is rejected here. Use **Add to a side** on the same page instead of another join link.

**Add to a side** places someone who already signed in onto Alpha, Beta, or Gamma, including a player who is already on another side. The member control searches by name or email as you type and lists partial matches. Arrow keys, Enter, and a tap choose someone. Captains and admins can add or remove those memberships. Players cannot. The club role does not change.

Admins open **Admin → Members** to see each member's name, email, and role (`player`, `captain`, or `admin`). A search box filters that list by name or email as you type. Matching is a case-insensitive substring, so `sha` finds Akshay, and the clear button resets the list. They can switch a member between player and captain. An admin cannot change their own role, and the last admin cannot be removed. Each member with an email has **Reset password**. The dialog asks before it creates a link, then offers **Send reset email** or **Copy reset link**. Captains and players cannot change roles or reset passwords. The View-as switcher hides the button when the preview is not admin. The Edge Function still checks the saved `profiles.role`, so a preview cannot grant the action. Captains still use **Invites** to invite players and to add an existing member to a side.

The same two variables power announcements, activities, schedules, polls, and dues. Do not add a service role key or a Google Sheets credential to the Vite env. Schedule rows are seeded in Postgres; the browser only reads and writes Supabase.

## Production build

```bash
npm run build
```

Output directory: `dist`.

## Cloudflare Pages

This is a static single-page app.

| Setting | Value |
| --- | --- |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Node | 20 or newer |

Set these environment variables on the Pages project **before** the build. Vite reads them at build time, not at request time:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `VITE_VENMO_ENABLED` — set to `true` to show Venmo pay buttons. Unset or any other value keeps Venmo hidden. Defaults to off.
- `VITE_VENMO_USERNAME` — optional public Venmo handle, without `@`. Used only when Venmo is enabled, and only until the first Splitwise refresh stores a real `VENMO_USERNAME`. The old placeholder `cheetahs` is ignored. Do not put Splitwise keys here.

`public/_redirects` is copied into `dist` and sends every path to `index.html` with status 200 so `/login`, `/signup`, `/auth/callback`, `/join/:token`, `/reset-password`, `/announcements`, `/activities`, `/schedules`, `/polls`, `/dues`, `/dues/:memberId`, `/feedback`, `/invites`, `/access`, `/admin`, and `/admin/members` survive a refresh:

```
/*    /index.html   200
```

## Database

SQL lives in `supabase/migrations`. Files through the invite workflow are already applied on the club project. Filename order matches the remote migration history. On a brand-new database, apply that directory with the Supabase CLI (`supabase db push`). Do not re-apply a file that is already in the remote history.

Phase 3 dues live in `supabase/migrations/20261106010000_phase3_dues.sql`. Amounts are USD cents. That in-app ledger is a scratch pad. My dues reads the winter finance sheet. Splitwise stays on the Dues page as a second copy, with Venmo pay links. Sheet setup is in [docs/finance-sheet.md](docs/finance-sheet.md). Splitwise setup is in [docs/splitwise-venmo.md](docs/splitwise-venmo.md).

On My dues a player can tap **Paid** or **Need clarification**. Those rows live in `dues_player_responses` (`supabase/migrations/20261205060000_dues_player_responses.sql`). Apply that file before the buttons will save. Until then, My dues still shows the sheet balance and hides them. Neither tap changes the sheet balance or writes `dues_payments`. Admins review them under **Dues responses** and see a count of open clarifications on Dues. The app does not email on each tap. A later digest can call `public.dues_open_clarifications()`.

A player's own page is `https://cheetahs-club.pages.dev/dues`. A link for one member is `https://cheetahs-club.pages.dev/dues/<profile-uuid>`. Both require sign-in. A player only sees their own rows. Captains and admins can open another member's id. Apply `supabase/migrations/20261114211000_sheet_dues.sql` and `supabase/migrations/20261116154636_game_dues_ledger.sql` before deploying:

```bash
supabase functions deploy sync-finance-sheet --no-verify-jwt --project-ref lutcbvzunjcosncvdyke
```

Apply `supabase/migrations/20261106180000_splitwise_snapshot.sql` on project `lutcbvzunjcosncvdyke` (`supabase db push`, or paste the file into the SQL editor). Do not put `SPLITWISE_API_KEY`, an OAuth secret, or the service role key in a `VITE_` variable or in git.

| Secret | Value |
| --- | --- |
| `SPLITWISE_API_KEY` | Personal API key from the treasurer's app at [secure.splitwise.com/apps](https://secure.splitwise.com/apps). Sent as `Authorization: Bearer`. Prefer this over OAuth. |
| `SPLITWISE_GROUP_ID` | Numeric id from `https://secure.splitwise.com/groups/<id>`. Not `0` (that id is non-group expenses). |
| `SPLITWISE_GROUP_NAME` | Optional exact group name if `SPLITWISE_GROUP_ID` is unset. The id wins when both are set. |
| `VENMO_USERNAME` | Club Venmo handle, without `@`. Public. After a refresh, pay links use this when `VITE_VENMO_ENABLED=true`. The placeholder `cheetahs` is not a handle. |
| `SPLITWISE_CRON_SECRET` | Optional legacy fallback. The scheduled job does not need it. The migration stores a random secret in Vault and the function reads that. |
| `SPLITWISE_CLIENT_ID`, `SPLITWISE_CLIENT_SECRET`, `SPLITWISE_REFRESH_TOKEN` | Optional OAuth refresh, used only when `SPLITWISE_API_KEY` is unset. |

Venmo pay buttons stay hidden until a Pages build sets `VITE_VENMO_ENABLED=true` and a real handle is available. `VITE_VENMO_USERNAME` is the public fallback handle baked in at build time, before the first refresh. It is ignored when it is unset or still `cheetahs`. After a refresh, pay links use `VENMO_USERNAME` only when that secret is a real handle and Venmo is enabled. Pages build vars are the two Supabase values plus these Venmo settings. Never add a Splitwise secret there.

```bash
supabase functions deploy sync-splitwise --no-verify-jwt --project-ref lutcbvzunjcosncvdyke
supabase functions deploy splitwise-ensure-member --project-ref lutcbvzunjcosncvdyke
supabase functions deploy sync-feedback-sheet --no-verify-jwt --project-ref lutcbvzunjcosncvdyke
supabase secrets set \
  SPLITWISE_API_KEY='the treasurer key' \
  SPLITWISE_GROUP_ID='12345678' \
  VENMO_USERNAME='the-club-handle' \
  --project-ref lutcbvzunjcosncvdyke
```

`sync-splitwise` still requires a captain or admin JWT, the cron header, or the service role. `--no-verify-jwt` only lets the cron request reach that check. `splitwise-ensure-member` keeps the gateway JWT check on. Do not pass `--no-verify-jwt` for it. Apply `supabase/migrations/20261107043000_splitwise_membership.sql` first. Sign-in adds the member's email to the group when it is missing. An admin can backfill from Dues. Players read only their mapped balance row.

Apply `supabase/migrations/20261113043000_splitwise_twice_daily_sync.sql` so the copy refreshes at 00:15 and 12:15 UTC. That migration enables `pg_cron` and `pg_net`, stores the cron secret in Vault, and does not ask anyone to paste `SPLITWISE_CRON_SECRET`. Redeploy `sync-splitwise` after it so the function accepts the Vault secret. Dues shows the last successful sync in the viewer's local time zone.

`public.feedback` holds app feedback. Signed-in members insert their own rows. Admins can read all of them. Row level security enforces that. A category tag (`[Feature] `, `[Bug] `, or `[Other] `) is stored at the start of `body`. The insert still uses the same columns, and `stamp_feedback` still stamps identity. Apply `supabase/migrations/20261113043100_feedback_google_sheet.sql` and deploy `sync-feedback-sheet` to copy rows onto the club sheet. The insert is saved even when the sheet write fails. Setup is in [docs/feedback-sync.md](docs/feedback-sync.md).

Phase 2 adds `announcements`, `activities`, `schedule_events`, `polls`, `poll_options`, and `poll_votes`. Signed-in members can read them. Admins and captains can change announcements, activities, schedule events, and polls. Any signed-in member can vote once on an open poll. Vote totals come from `public.poll_tallies()`, which does not return voter ids.

`schedule_events` holds league games, umpiring duties, practice, and other events (`event_type` is `league_game`, `umpiring`, `practice`, or `other`). `game_date`, `start_time`, and optional `end_time` are Pacific wall-clock values. `starts_at` and `ends_at` are the matching UTC instants. A null `team_id` on practice or other means the event is club-wide. `created_by` is stamped from the signed-in user on insert. Signed-in members can read every row. Admins and captains can insert. Admins, captains, and the creating user can update and delete. The schedules screen shows create, edit, and delete only to admins and captains, and delete asks for confirmation. Players stay read-only in the UI. The winter league games are seeded from the Alpha, Beta, and Gamma tabs of the winter sheet. Schedules and This Week list only those Cheetahs league games. Wednesday practice is a separate filter. Umpiring duties are not shown as games. Completed lists league games whose `match_status` is `completed` or that have a posted result, with the Win or Loss chip, scorecard link, and YouTube icon when a video is posted. Upcoming lists league games that have not started and have no result. A past start by itself does not put a game in Completed.

The home page section **What's happening this week** lists events whose `game_date` falls in the current club week. A week is Monday through Sunday in America/Los_Angeles.

Wednesday Cheetahs practice is seeded from the next Wednesday after 2026-11-05 (2026-11-11) through 2027-03-31, 8:30–10:00 PM Pacific, at US Cricket Store, 121 Ranch Dr, Milpitas, CA 95035. Those rows are club-wide (`team_id` null, `event_type` `practice`).

On create, admins and captains can mark a schedule event or an activity as recurring: Daily, Weekly, Biweekly, or Monthly, in America/Los_Angeles civil dates. They choose an inclusive end date or a number of occurrences. The app writes one row per date, up to 52. A longer range is rejected and nothing is saved. Rows from one save share `series_id`. Editing or deleting one row does not change the others.

League games store `venue_side` (`home` or `away`). The winter sheet has no home/away column, so seeded rows stay null and the cards show — until a captain sets them. `ball_color` and `dress_code` are optional overrides. When they are null, Alpha and Beta display White Ball and Cheetahs Colors, and Gamma displays Pink Ball and Whites. `result` is `win`, `loss`, `draw`, or `nr`. `scorecard_url` is an http(s) link. `match_status` is `scheduled` or `completed`. A past start is treated as completed even when the status is still scheduled. Result and scorecard show on completed league games. Players can read these fields. Admins and captains write them.

Scorecard links are public `https://cricclubs.com` URLs. Captains paste or edit them on the game. The only stream links on record here are the three CricketCraze setup links Ben supplied, matched by side, opponent, and Pacific date. `result` stays null because those pages did not return a verifiable win or loss. The matches are Beta vs Livermore Monks on 1 Nov 2026, Alpha vs Cougars Black on 1 Nov 2026, and Alpha vs BT Knights on 25 Oct 2026 at Caroline Davis School. That October game was not on the winter sheet, so the migration adds the row. No other scorecards were invented, and no Gamma link was on record.

Apply `supabase/migrations/20261107120000_game_video_url.sql` on project `lutcbvzunjcosncvdyke` before the app build that reads `video_url`. It adds a nullable `video_url` text column. The value must be an http or https link on `youtube.com` or `youtu.be` (subdomains such as `www`, `m`, and `music` are allowed), 17 to 500 characters. Members can read it. `schedule_events_update_staff` still uses `private.is_staff()` or the creating member, the same row check as a result edit. `stamp_schedule_event` rejects a change to `video_url` unless `private.is_staff()`, so players can only view the link. Captains and admins add, edit, or clear it on the game form or with Add video link on a completed game. A posted link shows a YouTube play icon beside the result and scorecard.

`public.invites` holds player join links. Admins and captains can insert, read, and revoke pending rows (`private.is_staff()`). Players cannot read the table, so tokens are not listed to them. Accepting a link is `accept-invite` (service role). `preview-invite` checks a token before the form is shown. Both functions authenticate with the token itself (`verify_jwt` is off; see `supabase/config.toml`). Deploy them with the Supabase CLI if they are not already on the project:

```bash
supabase functions deploy preview-invite --no-verify-jwt --project-ref lutcbvzunjcosncvdyke
supabase functions deploy accept-invite --no-verify-jwt --project-ref lutcbvzunjcosncvdyke
supabase functions deploy send-invite-email --project-ref lutcbvzunjcosncvdyke
supabase functions deploy finish-google-signin --project-ref lutcbvzunjcosncvdyke
supabase functions deploy request-access --no-verify-jwt --project-ref lutcbvzunjcosncvdyke
supabase functions deploy notify-access-request --project-ref lutcbvzunjcosncvdyke
supabase functions deploy send-access-decision --project-ref lutcbvzunjcosncvdyke
```

Apply `supabase/migrations/20261114194433_access_requests.sql` on project `lutcbvzunjcosncvdyke` after those three access functions and the updated `accept-invite` and `finish-google-signin` are deployed. The migration marks every current profile active, then new accounts stay pending unless invite signup sets `app_metadata.access` to `active`. An old invite function does not set that claim, so deploy the functions before someone uses a join link against the new database. No new secrets: approver and decision mail reuse `INVITE_SMTP_USER`, `INVITE_SMTP_PASS`, `INVITE_FROM_NAME`, and `APP_ORIGIN`. If those secrets are missing, the request is still saved and the Access badge is the notice.

`finish-google-signin` keeps JWT verification on. Apply `supabase/migrations/20261106041946_google_oauth_profile.sql` before relying on the avatar column. Google Cloud and Supabase URL steps are in [docs/google-sign-in.md](docs/google-sign-in.md).

`send-invite-email` keeps JWT verification on. Only a signed-in captain or admin can call it. It loads the pending invite with that user's row level security, then sends the join link. It does not take an email address or token from the browser.

Set these secrets on project `lutcbvzunjcosncvdyke` before sends will work. Do not put them in Vite env or in git.

| Secret | Value |
| --- | --- |
| `INVITE_SMTP_USER` | `cheetahscc123@gmail.com` |
| `INVITE_SMTP_PASS` | Gmail App Password for that mailbox (2-Step Verification required). Not the normal Gmail password. |
| `INVITE_FROM_NAME` | Optional. Defaults to `Cheetahs Cricket Club`. |
| `APP_ORIGIN` | Optional. Defaults to `https://cheetahs-club.pages.dev`. |

```bash
supabase secrets set \
  INVITE_SMTP_USER=cheetahscc123@gmail.com \
  INVITE_SMTP_PASS='the app password' \
  INVITE_FROM_NAME='Cheetahs Cricket Club' \
  --project-ref lutcbvzunjcosncvdyke
```

The function uses Gmail SMTP on port 465. Supabase Edge blocks outbound ports 25 and 587. Until `INVITE_SMTP_PASS` is set, captains still get the copyable join link.

`admin-reset-password` keeps JWT verification on (`verify_jwt = true`). Do not deploy it with `--no-verify-jwt`. A signed-in user calls it. The function checks `profiles.role` for that user and continues only for `admin`. It does not read the View-as preview. It then uses `SUPABASE_SERVICE_ROLE_KEY` (provided to Edge Functions; do not put it in Vite or git) and `auth.admin.generateLink({ type: 'recovery' })`. The link redirects to `/reset-password`. The same `INVITE_SMTP_*` secrets send the email from `cheetahscc123@gmail.com`. If those secrets are missing, the function still returns the link and says to copy it for WhatsApp.

```bash
supabase functions deploy admin-reset-password --project-ref lutcbvzunjcosncvdyke
```

`supabase/migrations/20261106042410_password_reset_audit.sql` creates `public.password_reset_audit`. It is applied on project `lutcbvzunjcosncvdyke`. Admins can read it. Only the service role can insert. The row stores the admin id, the member id, whether an email was requested, and whether SMTP accepted it. It does not store the link. On a fresh database, `supabase db push` applies that file with the rest. Do not run it again if version `20261106042410` is already in the migration history.

In Authentication → URL Configuration, allow these redirect URLs so the recovery link can land on the reset page:

- `https://cheetahs-club.pages.dev/reset-password`
- `http://localhost:5173/reset-password`
- `http://127.0.0.1:5173/reset-password`
- `http://localhost:4173/reset-password`
- `http://127.0.0.1:4173/reset-password`

The member opens the link, the app hears `PASSWORD_RECOVERY`, and `/reset-password` asks for a new password and a matching confirmation (8 to 72 characters).

Admins list members with `public.list_club_members()` and change a role with `public.set_member_role(target_id, new_role)`. Both are security-invoker wrappers. The privileged work runs in `private`, and only an admin can call it successfully. `authenticated` cannot update `profiles.role` directly. Trigger `profiles_guard_role` rejects a role change from anyone except an admin changing someone else, and it rejects removing the last admin. Signup and invite acceptance still store `player`.

`public.team_members` is who plays for which side. Signed-in members can read it. Insert and delete are allowed only when `private.is_staff()` is true, so an admin or captain can add an existing member to Alpha, Beta, or Gamma, and a player cannot add themselves. There is no update policy. `anon` cannot insert, update, delete, or truncate the table, because truncate ignores row level security. Row level security is forced. `accept-invite` still inserts the new player's side with the service role, which bypasses those policies. The migration is `20261105192141_staff_team_membership.sql`, applied on project `lutcbvzunjcosncvdyke`.

Captains and admins load that picker with `public.list_team_roster()`. It is a security-invoker wrapper around `private.list_team_roster()`, which is security definer, checks `private.is_staff()`, and reads email from `auth.users`. Players cannot call it. `public.list_club_members()` stays admin-only and is still what **Admin → Members** uses for role changes.
