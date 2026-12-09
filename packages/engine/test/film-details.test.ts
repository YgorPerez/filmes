// The Ficha técnica (#558): what the Catálogo knows of a film beyond its
// card, read from the rebuilt SQLite only.
import { appendFileSync, cpSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import { filmDetails, rebuild, Run, TMDB_ATTRIBUTION } from '../src/index.ts'
import { ROOT, useFixture, type Fixture } from './fixture.ts'
import { RECORDED } from './sources/support.ts'

test('a film with crew, country, language and a ClassInd row comes out with each', async () => {
  const fixture = useFixture()

  const [details] = await fixture.ok(filmDetails({ films: ['tt9055801'] }))

  expect(details).toEqual({
    id: 'tt9055801',
    runtime: '1h44',
    countries: [{ id: 'Q9055806', name: 'Terra Firme' }],
    originalLanguages: [
      { id: 'Q1860', name: 'inglês' },
      { id: 'Q5146', name: 'português' },
    ],
    studios: [{ id: 'Q9055807', name: 'Estúdio Aurora' }],
    distributors: [{ id: 'Q9055808', name: 'Distribuidora Farol' }],
    crew: {
      director: [{ id: 'Q9055801', name: 'Irene Faria' }],
      writer: [{ id: 'Q9055802', name: 'Paulo Sena' }],
      // The Portuguese label wins over the entity's.
      cinematography: [{ id: 'Q9055803', name: 'Lúcia Mendes' }],
      // No Portuguese label: the English one.
      producer: [{ id: 'Q9055804', name: 'Mark Ellis' }],
      music: [{ id: 'Q9055805', name: 'Joana Brito' }],
    },
    // The IMDb's top 3 in billing order (the second has no Wikidata item),
    // then the other cast edges by name.
    cast: [
      { id: 'Q9055811', name: 'Zeca Prates', photo: null, character: null },
      { id: 'Q9055809', name: 'Bruna Leal', photo: null, character: null },
      { id: 'Q9055810', name: 'Ana Torres', photo: null, character: null },
      { id: 'Q9055812', name: 'Carlos Dias', photo: null, character: null },
    ],
    // ClassInd only, never the MPA's R.
    ageRating: '14',
    ageRatingSource: 'Wikidata',
    tags: [],
    backdrop: null,
    attributions: [],
  })
})

test('a film with nothing comes out with empty lists and nulls, in the order asked', async () => {
  const fixture = useFixture()

  const details = await fixture.ok(
    filmDetails({ films: ['tt9055802', 'tt9055801'] }),
  )

  expect(details.map((d) => d.id)).toEqual(['tt9055802', 'tt9055801'])
  expect(details[0]).toEqual({
    id: 'tt9055802',
    runtime: null,
    countries: [],
    originalLanguages: [],
    studios: [],
    distributors: [],
    crew: {
      director: [],
      writer: [],
      cinematography: [],
      producer: [],
      music: [],
    },
    cast: [],
    ageRating: null,
    ageRatingSource: null,
    tags: [],
    backdrop: null,
    attributions: [],
  })
})

test('an id out of the Catálogo fails unknown_target', async () => {
  const fixture = useFixture()

  const outcome = await fixture.run(
    filmDetails({ films: ['tt9055801', 'tt0000000'] }),
  )

  expect(outcome.exitCode).toBe(1)
  expect(outcome.output).toEqual({
    error: {
      code: 'unknown_target',
      message: 'tt0000000 não está no Catálogo',
    },
  })
})

test('with TMDB, the cast comes with photos and characters, matched to the Catálogo by name', async () => {
  const fixture = useFixture()

  const [details] = await fixture.ok(
    filmDetails({ films: ['tt9055801'] }),
    RECORDED,
  )

  // TMDB's billing order, up to 10.
  expect(details?.cast).toHaveLength(10)
  expect(details?.cast.slice(0, 4)).toEqual([
    {
      id: 'Q9055811',
      name: 'Zeca Prates',
      photo: 'https://image.tmdb.org/t/p/w185/zEcAPrAtEs.jpg',
      character: 'Tomé',
    },
    // No one of that name in the film's cast: no link.
    { id: null, name: 'Rita Novaes', photo: null, character: 'Dora' },
    // "Ana Tôrres" folds to the Catálogo's "Ana Torres", whose name it takes.
    {
      id: 'Q9055810',
      name: 'Ana Torres',
      photo: 'https://image.tmdb.org/t/p/w185/aNaToRrEs.jpg',
      character: 'Lia',
    },
    { id: null, name: 'Figurante 1', photo: null, character: 'Passageiro 1' },
  ])
  // Wikidata's ClassInd 14 wins over TMDB's 16.
  expect(details).toMatchObject({
    ageRating: '14',
    ageRatingSource: 'Wikidata',
    backdrop: 'https://image.tmdb.org/t/p/w1280/fIcHaB.jpg',
    attributions: [TMDB_ATTRIBUTION],
  })
})

test("with no ClassInd in Wikidata, the age rating is TMDB's BR certification", async () => {
  const fixture = useFixture()

  const [details] = await fixture.ok(
    filmDetails({ films: ['tt9055802'] }),
    RECORDED,
  )

  expect(details).toMatchObject({
    cast: [],
    ageRating: '10',
    ageRatingSource: 'TMDB',
    backdrop: 'https://image.tmdb.org/t/p/w1280/vAzIaPt.jpg',
    attributions: [TMDB_ATTRIBUTION],
  })
})

test("an empty TMDB answer leaves the Catálogo's Ficha", async () => {
  const fixture = useFixture()

  const [withTmdb] = await fixture.ok(
    filmDetails({ films: ['tt9000105'] }),
    RECORDED,
  )
  const [catalogOnly] = await fixture.ok(filmDetails({ films: ['tt9000105'] }))

  expect(withTmdb).toEqual(catalogOnly)
  expect(withTmdb?.attributions).toEqual([])
})

test("without the TMDB key, the Catálogo's Ficha and the card's warning once", async () => {
  const fixture = useFixture()

  const { details, warnings } = await fixture.ok(
    Effect.gen(function* () {
      const details = yield* filmDetails({ films: ['tt9055801', 'tt9055802'] })
      return { details, warnings: yield* (yield* Run).warnings }
    }),
    { FILMES_TMDB_CHAVE: undefined },
  )

  expect(details[0]?.cast[0]).toEqual({
    id: 'Q9055811',
    name: 'Zeca Prates',
    photo: null,
    character: null,
  })
  expect(details.map((d) => d.backdrop)).toEqual([null, null])
  expect(details[1]?.ageRating).toBeNull()
  expect(warnings).toEqual([
    'TMDB sem chave de API (defina FILMES_TMDB_CHAVE); os filmes saem sem capa, sem título em português e sem sinopse',
  ])
})

/** Rebuilds the fixture over a catalog copy with the films of
 * `tests/fixture/film_tags` (genome and MovieLens tags) and of
 * `tests/fixture/model_tags` (Tags do modelo only). */
const addTaggedFilms = async (fixture: Fixture): Promise<void> => {
  const catalog = join(fixture.root, 'catalog')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  const extra = [
    ['film_tags', 'filmes.csv'],
    ['film_tags', 'genoma.csv'],
    ['film_tags', 'tags_movielens.csv'],
    ['model_tags', 'filmes.csv'],
    ['model_tags', 'tags_do_modelo.csv'],
  ] as const
  for (const [folder, file] of extra) {
    const csv = readFileSync(join(ROOT, 'tests/fixture', folder, file), 'utf8')
    const target = join(catalog, file)
    appendFileSync(
      target,
      existsSync(target) ? csv.slice(csv.indexOf('\n') + 1) : csv,
    )
  }
  await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })
}

test('the own tags with a label come out in order, up to 5, genome first, never a Tag do modelo', async () => {
  const fixture = useFixture()
  await addTaggedFilms(fixture)

  const details = await fixture.ok(
    filmDetails({
      films: ['tt9056501', 'tt9056503', 'tt9056502', 'tt9043101'],
    }),
  )

  expect(details.map((d) => d.tags)).toEqual([
    // "great" is hidden and "made up tag" has no label; "melancholic" is
    // the sixth; the MovieLens "twist ending" loses to the genome.
    [
      { tag: 'dark', label: 'sombrio' },
      { tag: 'atmospheric', label: 'atmosférico' },
      { tag: 'surreal', label: 'surreal' },
      { tag: 'funny', label: 'engraçado' },
      { tag: 'stylized', label: 'estilizado' },
    ],
    // "twist ending" is below the genome's 0.6.
    [{ tag: 'melancholic', label: 'melancólico' }],
    // No genome: the MovieLens tags from 3 users ("dark" has 2); "007
    // (series)" has the label of "007", which is shown once.
    [
      { tag: 'atmospheric', label: 'atmosférico' },
      { tag: '007', label: '007' },
      { tag: 'funny', label: 'engraçado' },
    ],
    // Riso Solto has only Tags do modelo.
    [],
  ])
})

test('a film with only another country’s rating shows it converted, with the country (#1222)', async () => {
  const fixture = useFixture()

  // tt9000102 has the Kijkwijzer's AL and no ClassInd; tt9055801 has one.
  const [converted, classInd] = await fixture.ok(
    filmDetails({ films: ['tt9000102', 'tt9055801'] }),
  )

  expect(converted?.ageRating).toBeNull()
  expect(converted?.convertedRating).toEqual({
    rating: 'L',
    from: 'convertida do Kijkwijzer AL (Países Baixos)',
  })
  expect(classInd?.ageRating).toBe('14')
  expect(classInd).not.toHaveProperty('convertedRating')
})
