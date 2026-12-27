import { test } from 'node:test'
import assert from 'node:assert/strict'
import { finderClient } from './client.ts'
import {
  brazilLine,
  releaseCountries,
  releaseTimeline,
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

await test('the timeline: a card per date, from the first one, whatever the type', () => {
  assert.deepEqual(
    releaseTimeline(RELEASES).map(({ day, types, countries }) => [
      day,
      types,
      countries.map(({ name, line }) => `${name}: ${line}`),
    ]),
    [
      ['20 mai 2019', 'Pré-estreia', ['França: Pré-estreia · TP']],
      [
        '1 jun 2019',
        'Cinema',
        ['Alemanha: Cinema · 12', 'Estados Unidos: Cinema · R'],
      ],
      ['5 jul 2019', 'Cinema', ['África do Sul: Cinema']],
      ['1 ago 2019', 'Cinema', ['Brasil: Cinema · 16']],
      ['20 ago 2019', 'Digital', ['Estados Unidos: Digital · R']],
    ],
  )
})

const DAY = '2001-12-19'

await test('a date with two types says how many countries each has', () => {
  const [day] = releaseTimeline([
    of('AT', 'Áustria', 'theatrical', DAY),
    of('DE', 'Alemanha', 'theatrical', DAY),
    of('US', 'Estados Unidos', 'digital', DAY),
  ])
  assert.equal(day!.types, 'Cinema 2 · Digital 1')
})

await test('a date shows four flags, Brazil first, and how many more countries', () => {
  const codes = ['DE', 'AT', 'BE', 'CA', 'BR', 'DK']
  const [day, next] = releaseTimeline([
    ...codes.map((code) => of(code, `País ${code}`, 'theatrical', DAY)),
    // The same country again, by another type, is not one more.
    of('DE', 'País DE', 'tv', DAY),
    of('FR', 'França', 'tv', '2001-12-20'),
  ])
  assert.deepEqual(day!.flags, ['BR', 'DE', 'AT', 'BE'])
  assert.equal(day!.more, 2)
  assert.equal(day!.brazil, true)
  assert.equal(day!.countries[0]!.code, 'BR')
  assert.deepEqual([next!.flags, next!.more, next!.brazil], [['FR'], 0, false])
})

await test('a year is written where it starts, and years far apart say how far', () => {
  const dates = ['2001-12-10', '2001-12-19', '2002-01-04', '2003-01-03']
  const days = releaseTimeline(
    [...dates, '2004-01-03', '2026-02-01'].map((date) =>
      of('FR', 'França', 'theatrical', date),
    ),
  )
  assert.deepEqual(
    days.map(({ year, breaks }) => [year, breaks]),
    [
      ['2001', false],
      [undefined, false],
      ['2002', false],
      ['2003', true],
      ['2004 · 1 ano depois', true],
      ['2026 · 22 anos depois', false],
    ],
  )
})

await test('a date in words says its types and countries, and the rest by number', () => {
  const names = ['Alemanha', 'Áustria', 'Bélgica', 'Canadá', 'Chile', 'Cuba']
  const [first, second] = releaseTimeline([
    ...names.map((name) => of(name, name, 'theatrical', DAY)),
    of('BR', 'Brasil', 'theatrical', DAY),
    of('US', 'Estados Unidos', 'digital', DAY),
    of('FR', 'França', 'tv', '2003-01-01'),
  ])
  assert.equal(
    first!.words,
    '19 dez 2001. Cinema: Brasil, Alemanha, Áustria, Bélgica e mais 3 países. Digital: Estados Unidos.',
  )
  assert.equal(second!.words, '1 jan 2003. TV: França.')
})

await test('the countries by letter, each with all its dates from the first', () => {
  assert.deepEqual(
    releaseCountries([
      ...RELEASES,
      of('US', 'Estados Unidos', 'tv', '2019-07-01'),
    ]),
    [
      ['ZA', 'África do Sul', '5 jul 2019', ['5 jul 2019: Cinema']],
      ['DE', 'Alemanha', '1 jun 2019', ['1 jun 2019: Cinema · 12']],
      ['BR', 'Brasil', '1 ago 2019', ['1 ago 2019: Cinema · 16']],
      [
        'US',
        'Estados Unidos',
        '3 datas',
        [
          '1 jun 2019: Cinema · R',
          '1 jul 2019: TV',
          '20 ago 2019: Digital · R',
        ],
      ],
      ['FR', 'França', '20 mai 2019', ['20 mai 2019: Pré-estreia · TP']],
    ].map(([code, name, detail, lines]) => ({ code, name, detail, lines })),
  )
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
