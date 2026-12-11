import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  choiceSettingsSet,
  filmPage,
  filmReason,
  personSeen,
  recommend,
  TMDB_ATTRIBUTION,
  type Vars,
} from '../src/index.ts'
import { ROOT, useFixture, type Fixture } from './fixture.ts'
import { titledCatalog } from './titled-catalog.ts'

const FIRST = 'tt9055801'
const SECOND = 'tt9055802'
const NAME = 'Fichas - Coleção'
const COLLECTION =
  'filme_id,colecao_id,nome,fonte,data\n' +
  `${SECOND},9055700,${NAME},TMDB,2026-11-20\n` +
  `${FIRST},9055700,${NAME},TMDB,2026-11-20\n`
const CATALOG = join(ROOT, 'tests/fixture/catalogo')
const catalogFile = (file: string) => readFileSync(join(CATALOG, file), 'utf8')

test('the TMDB collection lists the other films in release order', async () => {
  const fixture = useFixture()
  const vars = await titledCatalog(fixture, {
    files: {
      'filmes.csv':
        catalogFile('filmes.csv') + 'tt9055803,Ficha Nova,2020,90,500,,film,\n',
      'estreias.csv':
        catalogFile('estreias.csv') +
        'tt9055801,2020-12-01\ntt9055803,2020-05-01\n',
      'colecoes_tmdb.csv':
        COLLECTION + 'tt9055803,9055700,Fichas - Coleção,TMDB,2026-11-20\n',
    },
  })

  const page = await fixture.ok(filmPage({ id: 'tt9055802' }), vars)

  expect(page).toMatchObject({
    series: [],
    tmdbCollection: {
      name: 'Fichas - Coleção',
      films: [
        { id: 'tt9055803', title: 'Ficha Nova', year: 2020 },
        { id: 'tt9055801', title: 'Ficha Completa', year: 2019 },
      ],
    },
    attributions: [TMDB_ATTRIBUTION],
  })
})

const recommendSecond = async (
  fixture: Fixture,
  vars: Vars,
  seriesOrder?: 'off',
) => {
  const out = await fixture.ok(
    recommend({ attendees: ['bruno'], since: 2020, count: 100, seriesOrder }),
    vars,
  )
  return out.films.find((film) => film.id === SECOND)
}

const setChoices = (fixture: Fixture, vars: Vars, series?: number) =>
  fixture.ok(
    choiceSettingsSet({
      person: 'bruno',
      settings: {
        film: { min_votes: 500 },
        ...(series === undefined ? {} : { links: { series } }),
      },
    }),
    vars,
  )

test('a Nota lends strong Evidence to another film of the TMDB collection', async () => {
  const fixture = useFixture()
  const vars = await titledCatalog(fixture, {
    files: { 'colecoes_tmdb.csv': COLLECTION },
  })
  await setChoices(fixture, vars)
  await fixture.ok(
    personSeen({ person: 'bruno', film: FIRST, rating: '9/10' }),
    vars,
  )

  const sequel = await recommendSecond(fixture, vars)

  expect(sequel?.evidence.bruno ?? []).toContainEqual(
    expect.objectContaining({
      text: `deu 9 de 10 a Ficha Completa (2019), da mesma coleção ${NAME}`,
      strength: 'strong',
      kind: 'rating',
    }),
  )
  expect(sequel?.evidence.bruno ?? []).toContainEqual(
    expect.objectContaining({
      text: `da coleção ${NAME}, como 1 filme a que deu nota alta: Ficha Completa (2019)`,
      source: 'TMDB',
      kind: 'metadata',
    }),
  )
  expect(filmReason(sequel?.evidence ?? {})).toEqual({
    kind: 'entity',
    name: NAME,
    people: ['bruno'],
  })

  await setChoices(fixture, vars, 0)
  const after = await recommendSecond(fixture, vars)
  expect(after).toMatchObject({ id: SECOND })
  expect(
    after?.evidence.bruno?.filter((line) => line.text.includes('coleção')) ??
      [],
  ).toEqual([])
})

test('a shared Wikidata series takes precedence over a TMDB collection', async () => {
  const fixture = useFixture()
  const vars = await titledCatalog(fixture, {
    files: {
      'colecoes_tmdb.csv': COLLECTION,
      'arestas.csv':
        catalogFile('arestas.csv') +
        `${FIRST},serie,Q9016501,Wikidata,2026-11-20\n` +
        `${SECOND},serie,Q9016501,Wikidata,2026-11-20\n`,
    },
  })
  await setChoices(fixture, vars)
  await fixture.ok(
    personSeen({ person: 'bruno', film: FIRST, rating: '9/10' }),
    vars,
  )

  const sequel = await recommendSecond(fixture, vars, 'off')

  expect(sequel?.evidence.bruno?.map((line) => line.text)).toEqual(
    expect.arrayContaining([
      'deu 9 de 10 a Ficha Completa (2019), também da série Trilogia do Cais',
    ]),
  )
  expect(
    sequel?.evidence.bruno?.filter((line) => line.source === 'TMDB'),
  ).toEqual([])
})

test('the default Série na ordem admits a collection film when the preceding one is unseen', async () => {
  const fixture = useFixture()
  const vars = await titledCatalog(fixture, {
    files: {
      'colecoes_tmdb.csv': COLLECTION,
      'estreias.csv':
        catalogFile('estreias.csv') +
        `${FIRST},2019-12-01\n${SECOND},2020-07-01\n`,
    },
  })
  await setChoices(fixture, vars)

  expect(await recommendSecond(fixture, vars)).toMatchObject({ id: SECOND })
})
