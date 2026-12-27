import { test } from 'node:test'
import assert from 'node:assert/strict'
import { finderClient } from './client.ts'
import {
  brazilLine,
  releaseSections,
  type FilmRelease,
} from './release-dates.ts'

const of = (
  code: string,
  country: string,
  type: FilmRelease['type'],
  date: string,
  rating: string | null = null,
): FilmRelease => ({ code, country, type, date, rating })

/** In the engine's order: by type, date and country. */
const RELEASES = [
  of('FR', 'França', 'premiere', '2019-05-20', 'TP'),
  of('DE', 'Alemanha', 'theatrical', '2019-06-01', '12'),
  of('US', 'Estados Unidos', 'theatrical', '2019-06-01', 'R'),
  of('ZA', 'África do Sul', 'theatrical', '2019-07-05'),
  // Its line in the header says it: not among the other countries.
  of('BR', 'Brasil', 'theatrical', '2019-08-01', '16'),
  of('US', 'Estados Unidos', 'digital', '2019-08-20', 'R'),
]

await test('the line of Brazil says the dates it has, and none without one', () => {
  assert.equal(
    brazilLine({ cinema: '2019-08-01', digital: '2019-10-03' }),
    'No Brasil: 1\u00a0ago\u00a02019 nos cinemas · 3\u00a0out\u00a02019 em digital',
  )
  assert.equal(
    brazilLine({ cinema: '2026-12-10', digital: null }),
    'No Brasil: 10\u00a0dez\u00a02026 nos cinemas',
  )
  assert.equal(
    brazilLine({ cinema: null, digital: '2026-12-10' }),
    'No Brasil: 10\u00a0dez\u00a02026 em digital',
  )
  assert.equal(brazilLine({ cinema: null, digital: null }), undefined)
})

await test('by date: a section per type, each country with its day and rating', () => {
  assert.deepEqual(releaseSections(RELEASES, 'date'), [
    {
      title: 'Pré-estreia',
      rows: [{ code: 'FR', name: 'França', lines: ['20 mai 2019 · TP'] }],
    },
    {
      title: 'Cinema',
      rows: [
        { code: 'DE', name: 'Alemanha', lines: ['1 jun 2019 · 12'] },
        { code: 'US', name: 'Estados Unidos', lines: ['1 jun 2019 · R'] },
        { code: 'ZA', name: 'África do Sul', lines: ['5 jul 2019'] },
      ],
    },
    {
      title: 'Digital',
      rows: [
        { code: 'US', name: 'Estados Unidos', lines: ['20 ago 2019 · R'] },
      ],
    },
  ])
})

await test('by country: one list in alphabetical order, each with its dates and types', () => {
  assert.deepEqual(releaseSections(RELEASES, 'country'), [
    {
      rows: [
        { code: 'ZA', name: 'África do Sul', lines: ['Cinema: 5 jul 2019'] },
        { code: 'DE', name: 'Alemanha', lines: ['Cinema: 1 jun 2019 · 12'] },
        {
          code: 'US',
          name: 'Estados Unidos',
          lines: ['Cinema: 1 jun 2019 · R', 'Digital: 20 ago 2019 · R'],
        },
        {
          code: 'FR',
          name: 'França',
          lines: ['Pré-estreia: 20 mai 2019 · TP'],
        },
      ],
    },
  ])
})

await test('the app asks for the other countries under titulo, and a server from before them fails the read', async () => {
  const asked: unknown[] = []
  let answer: unknown = { releases: RELEASES }
  const client = finderClient(async (path, body) => {
    asked.push([path, body])
    return answer
  })
  assert.deepEqual(await client.foreignReleases('bruno', 'tt9055801'), RELEASES)
  assert.deepEqual(asked, [
    ['titulo', { person: 'bruno', film: 'tt9055801', part: 'dates' }],
  ])
  answer = { id: 'tt9055801', about: {} }
  await assert.rejects(client.foreignReleases('bruno', 'tt9055801'))
})
