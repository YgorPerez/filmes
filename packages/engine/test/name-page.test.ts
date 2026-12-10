// The name page (#474): a director's, actor's or writer's films by role,
// newest first, with the viewer's own mark on each and what she said of
// the name.
import { expect, test } from 'vite-plus/test'
import { choiceSettingsSet, namePage, personState } from '../src/index.ts'
import { useFixture } from './fixture.ts'

test('a director’s films, newest first, with the Catálogo’s data', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(namePage({ id: 'Q9000001' }))

  expect(page).toMatchObject({ id: 'Q9000001', name: 'Helena Prado' })
  expect(page.viewer).toBeNull()
  expect(page.roles.map((r) => r.role)).toEqual(['director'])
  expect(page.roles[0]!.films.map((f) => [f.id, f.year])).toEqual([
    ['tt9000105', 2023],
    ['tt9000104', 2021],
    ['tt9003401', 2019],
    ['tt9053502', 2019],
    ['tt9000103', 2018],
    ['tt9053501', 2018],
    ['tt9000102', 2015],
    ['tt9000101', 2012],
    ['tt9000106', 2010],
  ])
  expect(page.roles[0]!.films[1]).toEqual({
    id: 'tt9000104',
    title: 'As Horas Lentas',
    originalTitle: null,
    year: 2021,
    imdbRating: 7.4,
    imdbRatingText: '7,4',
    votes: 28000,
    votesText: '28 mil',
    billing: null,
    viewer: null,
  })
})

test('an actor’s place in the top-billed credits of each film', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(namePage({ id: 'Q9001902' }))

  expect(page.name).toBe('Rita Lobo')
  expect(page.roles.map((r) => r.role)).toEqual(['cast'])
  expect(page.roles[0]!.films.map((f) => [f.title, f.year, f.billing])).toEqual(
    [
      // A Série de TV she is in (#509's cast edge) is one of her titles.
      ['O Vale Calado', 2023, null],
      ['Voo Noturno', 2021, 2],
      ['Escala em Lisboa', 2020, null],
      ['Ponte Aérea', 2016, null],
    ],
  )
})

test('the viewer’s Nota and Já visto on each film', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(namePage({ id: 'Q9000001', viewer: 'bruno' }))

  const marks = new Map(
    page.roles[0]!.films.map((f) => [f.id, f.viewer] as const),
  )
  expect(marks.get('tt9000101')).toEqual({ rating: 10, seen: true })
  expect(marks.get('tt9000102')).toEqual({ rating: 9, seen: true })
  expect(marks.get('tt9000105')).toEqual({ rating: null, seen: false })
  expect(page.viewer).toEqual({
    person: 'bruno',
    links: [],
    statements: [],
  })
})

test('the viewer’s elo weight on the name’s roles and her Declarado on it', async () => {
  const fixture = useFixture()
  // Helena Prado directs; the cast weight is not one of her roles here.
  await fixture.ok(
    choiceSettingsSet({
      person: 'bruno',
      settings: { links: { director: 1.5, cast: 0 } },
    }),
  )
  await fixture.ok(
    personState({
      person: 'bruno',
      text: 'adoro os filmes dela',
      target: 'Q9000001',
      reaction: 'love',
      source: 'conversa',
      date: '2026-11-02',
    }),
  )

  const page = await fixture.ok(namePage({ id: 'Q9000001', viewer: 'bruno' }))

  expect(page.viewer).toEqual({
    person: 'bruno',
    links: [{ role: 'director', factor: 1.5 }],
    statements: [
      { text: 'adoro os filmes dela', date: '2026-11-02', source: 'conversa' },
    ],
  })
})

test.each([
  ['an id out of the Catálogo', 'Q0000000'],
  ['a genre, which has no filmography', 'Q9001801'],
])('%s is unknown_target', async (_, id) => {
  const fixture = useFixture()

  const outcome = await fixture.run(namePage({ id }))

  expect(outcome).toEqual({
    exitCode: 1,
    output: {
      error: { code: 'unknown_target', message: `${id} não está no Catálogo` },
    },
  })
})
