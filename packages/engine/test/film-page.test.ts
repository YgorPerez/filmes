// The film page (#472): everything the Catálogo knows of one film, and,
// for whoever looks, her own Fatos on it and why she would like it.
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  filmPage,
  personSeen,
  personState,
  personVeto,
  rebuild,
  type Vars,
} from '../src/index.ts'
import { ROOT, useFixture, type Fixture } from './fixture.ts'

/** Taste neighbours the small fixture can give: 3 of them, 5 films in
 * common, as in the bet's tests. */
const fewNeighbours = (fixture: Fixture): Vars => {
  const weights = readFileSync(join(ROOT, 'config/weights.toml'), 'utf8')
  const from = 'k = 50\nmin_shared = 10'
  if (!weights.includes(from)) throw new Error(`weights.toml has no ${from}`)
  const file = join(fixture.root, 'weights-test.toml')
  writeFileSync(file, weights.replace(from, 'k = 3\nmin_shared = 5'))
  return { FILMES_PESOS: file }
}

test('the film’s Catálogo data: titles, credits, genres and IMDb', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(filmPage({ id: 'tt9000101' }))

  expect(page).toMatchObject({
    id: 'tt9000101',
    title: 'O Farol de Areia',
    originalTitle: null,
    year: 2012,
    runtime: 112,
    duration: '1h52',
    votes: 45000,
    imdbUrl: 'https://www.imdb.com/title/tt9000101/',
    directors: [{ id: 'Q9000001', name: 'Helena Prado' }],
    writers: [{ id: 'Q9001901', name: 'Ana Ruiz' }],
    cast: [],
    series: [],
    viewer: null,
  })
})

test('an id out of the Catálogo is unknown_target', async () => {
  const fixture = useFixture()

  const outcome = await fixture.run(filmPage({ id: 'tt0000000' }))

  expect(outcome).toEqual({
    exitCode: 1,
    output: {
      error: {
        code: 'unknown_target',
        message: 'tt0000000 não está no Catálogo',
      },
    },
  })
})

test('the viewer’s Nota, Já visto and Evidence on a film she rated', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(filmPage({ id: 'tt9000101', viewer: 'bruno' }))

  expect(page.viewer).toMatchObject({
    person: 'bruno',
    rating: {
      value: 10,
      text: '10',
      date: '2025-06-01',
      source: 'Letterboxd do Bruno',
    },
    seen: { date: '2025-06-01', source: 'Letterboxd do Bruno' },
    watchlist: null,
    vetoes: [],
    statements: [],
  })
  expect(page.viewer?.lines.slice(0, 2)).toEqual([
    {
      strength: 'strong',
      text: 'já viu',
      source: 'Letterboxd do Bruno',
      against: true,
    },
    {
      strength: 'strong',
      text: 'deu 9 de 10 a Maré Baixa (2015), também de Helena Prado',
      source: 'Letterboxd do Bruno',
      against: false,
    },
  ])
})

test('a film the viewer never rated: no Nota, and her Nota prevista', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(
    filmPage({ id: 'tt9000601', viewer: 'bruno' }),
    fewNeighbours(fixture),
  )

  expect(page.title).toBe('Pequenos Milagres')
  expect(page.viewer).toMatchObject({ rating: null, seen: null })
  expect(page.viewer?.predicted).toMatchObject({ text: '8,8' })
  expect(page.viewer?.predicted?.value).toBeCloseTo(8.84, 2)
  expect(page.viewer?.lines.length).toBeGreaterThan(0)
})

test('the top-billed cast and the series in release order', async () => {
  const fixture = useFixture()

  const flight = await fixture.ok(filmPage({ id: 'tt9001902' }))
  const pier = await fixture.ok(filmPage({ id: 'tt9016502' }))

  expect(flight.cast).toEqual([{ id: 'Q9001902', name: 'Rita Lobo' }])
  expect(pier.series).toEqual([
    {
      id: 'Q9016501',
      name: 'Trilogia do Cais',
      films: [
        { id: 'tt9016501', title: 'Cais', year: 2010, current: false },
        { id: 'tt9016502', title: 'Cais 2', year: 2012, current: true },
        { id: 'tt9016503', title: 'Cais 3', year: 2014, current: false },
        { id: 'tt9016504', title: 'Cais: Origens', year: 2016, current: false },
      ],
    },
  ])
})

test('the viewer’s Veto on one of the film’s entities and her Declarado on it', async () => {
  const fixture = useFixture()
  await fixture.ok(
    personVeto({
      person: 'bruno',
      text: 'nunca vê terror',
      target: 'Q9001801',
    }),
  )
  await fixture.ok(
    personState({
      person: 'bruno',
      text: 'odiei o final',
      target: 'tt9001801',
      reaction: 'dislike',
      source: 'conversa',
      date: '2026-11-02',
    }),
  )

  const page = await fixture.ok(filmPage({ id: 'tt9001801', viewer: 'bruno' }))

  expect(page.viewer?.vetoes).toEqual([
    {
      id: expect.any(String),
      text: 'nunca vê terror',
      target: 'Terror',
      onFilm: false,
    },
  ])
  expect(page.viewer?.statements).toEqual([
    {
      id: expect.any(String),
      text: 'odiei o final',
      date: '2026-11-02',
      source: 'conversa',
    },
  ])
})

// #473: the page takes a Veto on the film out by its fato_id, and says
// which Vetos are on the film itself.
test('a Veto on the film itself, with the fato_id that removes it', async () => {
  const fixture = useFixture()
  const veto = await fixture.ok(
    personVeto({ person: 'bruno', text: 'nunca mais', target: 'tt9001801' }),
  )

  const page = await fixture.ok(filmPage({ id: 'tt9001801', viewer: 'bruno' }))

  expect(page.viewer?.vetoes).toEqual([
    {
      id: veto.veto.factId,
      text: 'nunca mais',
      target: 'Porão Escuro',
      onFilm: true,
    },
  ])
})

// #473: a Nota from her file carries the fato_id that edits it in place.
test('a Nota written on the site, with the fato_id that edits it', async () => {
  const fixture = useFixture()
  const seen = await fixture.ok(
    personSeen({ person: 'bruno', film: 'tt9001801', rating: '6/10' }),
  )

  const page = await fixture.ok(filmPage({ id: 'tt9001801', viewer: 'bruno' }))

  expect(page.viewer?.rating).toMatchObject({ id: seen.seen.factId, value: 6 })
})

test('the Brazilian title first, the original below it', async () => {
  const fixture = useFixture()
  // The title sources go in a copy of the catalog, as in
  // catalog-titles.test.ts: the recorded `evaluate` reports hash the shared
  // one.
  const catalog = join(fixture.root, 'catalogo')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  const films = join(catalog, 'filmes.csv')
  writeFileSync(
    films,
    readFileSync(films, 'utf8')
      .split('\n')
      .map((line, i) =>
        line === ''
          ? line
          : i === 0
            ? `${line},titulo_original`
            : line.startsWith('tt9000101,')
              ? `${line},The Sand Lighthouse`
              : `${line},`,
      )
      .join('\n'),
  )
  writeFileSync(
    join(catalog, 'titulos.csv'),
    'filme_id,titulo,fonte\ntt9000101,O Farol,IMDb BR\n',
  )
  const vars = { FILMES_CATALOGO: catalog }
  await fixture.ok(rebuild, vars)

  const titled = await fixture.ok(filmPage({ id: 'tt9000101' }), vars)
  const plain = await fixture.ok(filmPage({ id: 'tt9000102' }), vars)

  expect(titled).toMatchObject({
    title: 'O Farol',
    originalTitle: 'The Sand Lighthouse',
  })
  expect(plain).toMatchObject({ title: 'Maré Baixa', originalTitle: null })
})
