import { test } from 'node:test'
import assert from 'node:assert/strict'
import { finderClient } from './client.ts'
import { countriesLine } from './other-titles.ts'

await test('the countries of a title, or that IMDb names none', () => {
  const title = { title: 'Fyr', codes: [], language: null }
  assert.equal(
    countriesLine({ ...title, countries: ['Alemanha', 'Áustria'] }),
    'Alemanha, Áustria',
  )
  assert.equal(countriesLine({ ...title, countries: [] }), 'País não informado')
})

await test('the app asks for the other titles under titulo, and a server from before them fails the read', async () => {
  const titles = [
    { title: 'Fyr', countries: ['Noruega'], codes: ['NO'], language: 'no' },
  ]
  const asked: unknown[] = []
  let answer: unknown = { titles }
  const client = finderClient(async (path, body) => {
    asked.push([path, body])
    return answer
  })
  assert.deepEqual(await client.otherTitles('bruno', 'tt9000101'), titles)
  assert.deepEqual(asked, [
    ['titulo', { person: 'bruno', film: 'tt9000101', part: 'titles' }],
  ])
  answer = { id: 'tt9000101', about: {} }
  await assert.rejects(client.otherTitles('bruno', 'tt9000101'))
})
