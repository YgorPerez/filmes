import { test } from 'node:test'
import assert from 'node:assert/strict'
import { avatarGroups, avatarImage } from './avatars.ts'

await test('an Avatar the gallery lists has its picture; any other id keeps the initial (#1951)', () => {
  assert.equal(
    avatarImage('anime/amber', 'png', 'https://finder.temestudo.cloud'),
    'https://finder.temestudo.cloud/avatares/anime/amber.png',
  )
  assert.equal(avatarImage('fox', 'svg'), '/avatares/fox.svg')
  for (const id of [undefined, null, '', 'removido', '../segredo'])
    assert.equal(avatarImage(id, 'png', 'https://x'), null)
})

await test('the gallery shows Bichos, then Retratos, each with its own Avatars', () => {
  assert.deepEqual(
    avatarGroups().map(({ title, avatars }) => [
      title,
      avatars.map((a) => a.id),
    ]),
    [
      ['Bichos', ['fox', 'monkey', 'capybara']],
      ['Retratos', ['anime/amber']],
    ],
  )
})
