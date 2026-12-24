import assert from 'node:assert/strict'
import { test } from 'node:test'
import { friendInvitePath, inviteKeyOf, invitePathOf } from './friend-invite.ts'

const KEY = `${'a'.repeat(43)}.${'B'.repeat(43)}`

void test('the code goes after the #, which a browser keeps to itself', () => {
  const url = new URL(friendInvitePath('ana', KEY), 'https://finder.example')
  assert.equal(url.pathname + url.search, '/u/ana')
  assert.equal(inviteKeyOf(url.hash), KEY)
  assert.equal(invitePathOf(url.href), `/u/ana#convite=${KEY}`)
})

void test('any other address carries no code', () => {
  for (const hash of [
    '',
    '#ja-viu',
    '#convite=',
    `#convite=${KEY}x`,
    `#${KEY}`,
  ])
    assert.equal(inviteKeyOf(hash), null)
})
