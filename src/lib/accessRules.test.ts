import assert from 'node:assert/strict'
import test from 'node:test'
import { approvalNotice, defaultTeamId, signupUrl } from './accessRules.ts'

test('the public sign-up link stays on /signup', () => {
  assert.equal(signupUrl('https://cheetahs-club.pages.dev'), 'https://cheetahs-club.pages.dev/signup')
  assert.equal(signupUrl('https://preview.cheetahs-club.pages.dev/'), 'https://preview.cheetahs-club.pages.dev/signup')
})

test('approval copy follows the account, not a side they will not play on', () => {
  assert.equal(
    approvalNotice({ name: 'Sam Okonkwo', teamName: 'Cheetahs Alpha', isSupporter: true, isPlayer: false }),
    'Sam Okonkwo can now see the club.',
  )
  assert.equal(
    approvalNotice({ name: 'Priya Shah', teamName: 'Cheetahs Gamma', isPlayer: false, note: 'Parent/guardian of Asha Shah.' }),
    'Priya Shah can now follow their player. They are not on a side.',
  )
  assert.equal(
    approvalNotice({ name: 'Ben', teamName: 'Cheetahs Alpha', isPlayer: true }),
    'Ben can now play with Cheetahs Alpha.',
  )
  assert.match(
    approvalNotice({ name: 'Priya', teamName: 'Cheetahs Gamma', note: 'Parent/guardian of Asha.' }),
    /follow their player/,
  )
  assert.match(approvalNotice({ name: 'Sam', teamName: 'Cheetahs Alpha', note: 'Club member. Alumni.' }), /see the club/)
})

test('approval defaults to a requested side the captain can assign', () => {
  assert.equal(defaultTeamId(['beta', 'alpha'], ['alpha']), 'alpha')
  assert.equal(defaultTeamId(['beta'], ['alpha', 'beta']), 'beta')
  assert.equal(defaultTeamId([], ['alpha']), 'alpha')
  assert.equal(defaultTeamId(['beta'], []), '')
})
