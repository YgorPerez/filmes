import { DatabaseSync } from 'node:sqlite'
import { readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, describe } from 'vite-plus/test'
import {
  choiceSettingsSet,
  filmPage,
  filmReason,
  personSeen,
  recommend,
  TMDB_ATTRIBUTION,
  type Vars,
  tagLabels,
  personRate,
  type Recommendation,
} from '../src/index.ts'
import { ROOT, useFixture, type Fixture } from './fixture.ts'
import { titledCatalog } from './titled-catalog.ts'
import { engineRecommendation, film } from './recommendation/support.ts'

// Tmdb collection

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

// Tag labels

// `config/tag_labels.toml` (#560): the pt-BR label of each Tag Genome tag a
// screen may show, or `hidden` for a tag that says nothing about the film.

const errorOf = async (fixture: Fixture) => {
  const outcome = await fixture.run(tagLabels)
  if (outcome.exitCode === 0) throw new Error('expected an error')
  return outcome.output.error
}

describe('tag labels', () => {
  test('the committed file gives labels and hides tags', async () => {
    const { labels, hidden } = await useFixture().ok(tagLabels)

    expect(labels.get('dark comedy')).toBe('humor negro')
    expect(hidden.has('good')).toBe(true)
    expect(labels.has('good')).toBe(false)
    expect(labels.size).toBeGreaterThan(100)
  })

  test('the committed file has lower-case keys and one of label or hidden', async () => {
    const { labels, hidden } = await useFixture().ok(tagLabels)

    for (const tag of [...labels.keys(), ...hidden])
      expect(tag).toBe(tag.toLowerCase())
    for (const tag of hidden) expect(labels.has(tag)).toBe(false)
  })

  test('a key with an upper-case letter is invalid_config', async () => {
    const fixture = useFixture()
    writeFileSync(
      join(fixture.config, 'tag_labels.toml'),
      '["Dark comedy"]\nlabel = "comédia de humor negro"\n',
    )

    expect(await errorOf(fixture)).toEqual({
      code: 'invalid_config',
      message: expect.stringContaining('"Dark comedy"'),
    })
  })

  test.each([
    ['both', 'label = "bom"\nhidden = true'],
    ['neither', ''],
    ['hidden = false', 'hidden = false'],
  ])('an entry with %s is invalid_config', async (_, body) => {
    const fixture = useFixture()
    writeFileSync(join(fixture.config, 'tag_labels.toml'), `[good]\n${body}\n`)

    expect(await errorOf(fixture)).toEqual({
      code: 'invalid_config',
      message: expect.stringContaining('"good"'),
    })
  })

  test('no file gives no labels', async () => {
    const fixture = useFixture()
    rmSync(join(fixture.config, 'tag_labels.toml'))

    const { labels, hidden } = await fixture.ok(tagLabels)

    expect(labels.size + hidden.size).toBe(0)
  })
})

const tmdbRecommendationsReviews = (out: Recommendation, title: string) =>
  (film(out, title).evidence.bruno ?? []).filter((e) => e.kind === 'review')

describe('TMDB recommendation fallback', () => {
  test('a recent film without MovieLens neighbours gives a weak Evidence', async () => {
    const fixture = useFixture()
    await fixture.ok(
      personRate({
        person: 'bruno',
        ratings: [{ film: 'tt9000104', rating: 9 }],
      }),
    )

    const out = await engineRecommendation(fixture, {
      attendees: ['bruno'],
      count: 50,
    })
    const [e] = tmdbRecommendationsReviews(out, 'Obra-Prima')

    expect([e?.text, e?.strength, e?.kind, e?.source, e?.date]).toEqual([
      'deu 9 de 10 a As Horas Lentas (2021); o TMDB recomenda este a quem viu As Horas Lentas (2021)',
      'weak',
      'review',
      'TMDB',
      '2026-12-10',
    ])
    expect(e?.contribution).toBe(0.3)
  })

  test('a seed with no year gives the line without one', async () => {
    const fixture = useFixture()
    // Sem Ano: in the Catálogo with no year, below the Candidato floor,
    // and recommending Obra-Prima; neither has a MovieLens neighbour row.
    const vars = await titledCatalog(fixture, {
      files: {
        'filmes.csv':
          catalogFile('filmes.csv') + 'tt9140601,Sem Ano,,90,500,,film,\n',
        'recomendacoes_tmdb.csv':
          catalogFile('recomendacoes_tmdb.csv') +
          'tt9140601,tt9005605,1,TMDB,2026-12-10\n',
      },
    })
    await fixture.ok(
      personRate({
        person: 'bruno',
        ratings: [{ film: 'tt9140601', rating: 9 }],
      }),
      vars,
    )

    const out = await engineRecommendation(
      fixture,
      { attendees: ['bruno'], count: 50 },
      vars,
    )

    expect(
      tmdbRecommendationsReviews(out, 'Obra-Prima').map((e) => e.text),
    ).toEqual([
      'deu 9 de 10 a Sem Ano; o TMDB recomenda este a quem viu Sem Ano',
    ])
  })

  test('a seed with MovieLens neighbours ignores its TMDB recommendations', async () => {
    const out = await engineRecommendation(useFixture(), {
      attendees: ['bruno'],
      count: 50,
    })

    expect(
      tmdbRecommendationsReviews(out, 'As Horas Lentas').filter(
        (e) => e.source === 'TMDB',
      ),
    ).toEqual([])
  })

  test('a recommended film with MovieLens neighbours gets no TMDB Evidence', async () => {
    const fixture = useFixture()
    await fixture.ok(
      personRate({
        person: 'bruno',
        ratings: [{ film: 'tt9000104', rating: 9 }],
      }),
    )

    const out = await engineRecommendation(fixture, {
      attendees: ['bruno'],
      count: 50,
    })

    expect(
      tmdbRecommendationsReviews(out, 'A Casa das Marés').filter(
        (e) => e.source === 'TMDB',
      ),
    ).toEqual([])
  })

  test('the Parecença uses a rank-weighted TMDB recommendation', async () => {
    const fixture = useFixture()
    await fixture.ok(
      personRate({
        person: 'bruno',
        ratings: [{ film: 'tt9000104', rating: 9 }],
      }),
    )

    const out = await engineRecommendation(fixture, {
      attendees: ['bruno'],
      similar: ['tt9000104'],
      count: 50,
    })

    expect(
      film(out, 'Obra-Prima').filmLines.map((line) => line.text),
    ).toContain('parecido com As Horas Lentas: recomendado pelo TMDB')
  })
  test('the rebuild lists every film on either side of vizinhos once, for the guard to look up', () => {
    const fixture = useFixture()
    const db = new DatabaseSync(fixture.database, { readOnly: true })
    const ids = (sql: string) =>
      db
        .prepare(sql)
        .all()
        .map((row) => String(row['filme_id']))
    const listed = ids(
      'SELECT filme_id FROM filmes_na_vizinhanca ORDER BY filme_id',
    )
    const both = ids(
      'SELECT filme_id FROM vizinhos UNION SELECT vizinho_id FROM vizinhos ORDER BY filme_id',
    )
    db.close()
    expect(listed.length).toBeGreaterThan(0)
    expect(listed).toEqual(both)
  })
})
