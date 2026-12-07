import assert from 'node:assert/strict'
import test from 'node:test'
import { includeInDuesRoster, matchSheetName, type RosterPerson } from './sheetLedger.ts'
import {
  announcementMatchesTeams,
  canAddApprovedGuardian,
  chooseViewingId,
  countsAsPlayer,
  eventForChildTeams,
  guardianSchemaMissing,
  normalizePlayerCode,
  peopleUsingApp,
  shouldSkipSplitwise,
  showingOneSide,
  supporterAccount,
} from './guardians.ts'

const GAMMA = '33333333-3333-4333-8333-333333333333'
const ALPHA = '11111111-1111-4111-8111-111111111111'

test('a login player can have one approved parent, a managed player two', () => {
  assert.equal(peopleUsingApp({ managed: false, isPlayer: true, approvedGuardians: 0 }), 1)
  assert.equal(canAddApprovedGuardian({ managed: false, isPlayer: true, approvedGuardians: 0 }), true)
  assert.equal(canAddApprovedGuardian({ managed: false, isPlayer: true, approvedGuardians: 1 }), false)
  assert.equal(canAddApprovedGuardian({ managed: true, isPlayer: true, approvedGuardians: 1 }), true)
  assert.equal(canAddApprovedGuardian({ managed: true, isPlayer: true, approvedGuardians: 2 }), false)
  assert.equal(peopleUsingApp({ managed: true, isPlayer: true, approvedGuardians: 2 }), 2)
})

test('parent-only accounts and the club login stay off the dues roster and playing XIs', () => {
  const parent: RosterPerson = { id: 'parent', fullName: 'Priya Shah', isPlayer: false }
  const club: RosterPerson = { id: 'club', fullName: 'Cheetahs Club', isPlayer: true }
  const managed: RosterPerson = { id: 'kid', fullName: 'Asha Shah', isPlayer: true }
  assert.equal(includeInDuesRoster(parent), false)
  assert.equal(includeInDuesRoster(club), false)
  assert.equal(includeInDuesRoster(managed), true)
  assert.equal(countsAsPlayer(parent), false)
  assert.equal(countsAsPlayer(club), false)
  assert.equal(countsAsPlayer(managed), true)
  assert.equal(matchSheetName('Priya Shah', [parent, managed], []), null)
  assert.equal(matchSheetName('Asha Shah', [parent, managed, club], []), 'kid')
  assert.equal(matchSheetName('Cheetahs Club', [club, managed], []), null)
})

test('a club member is not a player and the side filter lifts for the whole club', () => {
  assert.equal(supporterAccount({ is_player: false, is_supporter: true }), true)
  assert.equal(supporterAccount({ is_player: true, is_supporter: false }), false)
  assert.equal(supporterAccount({ is_player: false }), false)
  assert.equal(countsAsPlayer({ fullName: 'Sam Okonkwo', isPlayer: false }), false)
  assert.equal(shouldSkipSplitwise({ isPlayer: false, managed: false }), true)
  assert.equal(showingOneSide({ viewingChild: true, clubWide: false }), true)
  assert.equal(showingOneSide({ viewingChild: true, clubWide: true }), false)
  assert.equal(showingOneSide({ viewingChild: false, clubWide: true }), false)
})

test('splitwise skips parent-only and managed profiles', () => {
  assert.equal(shouldSkipSplitwise({ isPlayer: false, managed: false }), true)
  assert.equal(shouldSkipSplitwise({ isPlayer: true, managed: true }), true)
  assert.equal(shouldSkipSplitwise({ isPlayer: true, managed: false }), false)
  assert.equal(shouldSkipSplitwise({}), false)
})

test('player codes are six unambiguous characters', () => {
  assert.equal(normalizePlayerCode(' ab23cd '), 'AB23CD')
  assert.equal(normalizePlayerCode('AB23C0'), null)
  assert.equal(normalizePlayerCode('ABC'), null)
  assert.equal(normalizePlayerCode('OOOOOO'), null)
})

test('a playing XI for Gamma is shown for that child and not for Alpha', () => {
  const title = 'CHEETAHS GAMMA – PLAYING XI FOR SUNDAY, DEC 6th 2026!'
  const gamma = [{ name: 'Cheetahs Gamma', slug: 'gamma' }]
  const alpha = [{ name: 'Cheetahs Alpha', slug: 'alpha' }]
  assert.equal(announcementMatchesTeams(title, '', gamma), true)
  assert.equal(announcementMatchesTeams(title, '', alpha), false)
  assert.equal(announcementMatchesTeams('<p>Practice is cancelled</p>', '', gamma), false)
  assert.equal(announcementMatchesTeams('Notes', 'Alpha net session', alpha), true)
})

test('schedules keep the child side and club practice', () => {
  assert.equal(eventForChildTeams({ team_id: GAMMA, event_type: 'league_game' }, [GAMMA]), true)
  assert.equal(eventForChildTeams({ team_id: ALPHA, event_type: 'league_game' }, [GAMMA]), false)
  assert.equal(eventForChildTeams({ team_id: null, event_type: 'practice' }, [GAMMA]), true)
  assert.equal(eventForChildTeams({ team_id: null, event_type: 'other' }, [GAMMA]), false)
})

test('the header remembers a child and falls back to the player themselves', () => {
  assert.equal(
    chooseViewingId({ storedId: 'kid', selfId: 'parent', selfIsPlayer: true, wardIds: ['kid'] }),
    'kid',
  )
  assert.equal(
    chooseViewingId({ storedId: 'missing', selfId: 'parent', selfIsPlayer: true, wardIds: ['kid'] }),
    'parent',
  )
  assert.equal(
    chooseViewingId({ storedId: null, selfId: 'parent', selfIsPlayer: false, wardIds: ['kid', 'kid-2'] }),
    'kid',
  )
})

test('a missing guardian function is treated as not applied yet', () => {
  assert.equal(
    guardianSchemaMissing('Could not find the function public.guardian_features_ready in the schema cache'),
    true,
  )
  assert.equal(guardianSchemaMissing('choose a side'), false)
})
