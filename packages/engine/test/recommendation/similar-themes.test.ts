import {
  appendFileSync,
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  browseCatalog,
  childBirthYearSet,
  personVeto,
  rebuild,
  similarThemes,
  similarTitles,
} from '../../src/index.ts'
import { weightsWith } from './support.ts'
import { ROOT, suiteFixture, useFixture, type Fixture } from '../fixture.ts'

// The Parecidos of a title in rows by theme (#3842), over the films of
// `tests/fixture/theme_rows` (LEIAME.md, "Linhas por tema").

const CHRISTMAS = 'tt9384200'
const SUPPER = 'tt9384201'
const SLED = 'tt9384202'
const MODEL_ONLY = 'tt9384211'
const YARD = 'tt9384220'
const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

const withThemes = async (
  fixture: Fixture,
  more: (catalog: string) => void = () => {},
): Promise<Fixture> => {
  const catalog = join(fixture.root, 'catalog')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  const extra = join(ROOT, 'tests/fixture/theme_rows')
  for (const file of readdirSync(extra)) {
    const csv = readFileSync(join(extra, file), 'utf8')
    const target = join(catalog, file)
    appendFileSync(
      target,
      existsSync(target) ? csv.slice(csv.indexOf('\n') + 1) : csv,
    )
  }
  more(catalog)
  await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })
  return fixture
}

const themed = suiteFixture((fixture) => withThemes(fixture))

const rowsOf = async (fixture: Fixture, film: string, viewer?: string) =>
  (await fixture.ok(similarThemes({ film, viewer }))).map(
    ({ label, films }) => [label, films.map(({ title }) => title).sort()],
  )

test('a row is a theme of its own, with the similar titles that share it', async () => {
  // No row for "feriado" (the titles of "Natal"), "Papai Noel" (the same
  // theme as "Natal"), "neve" (three titles), "fotografia" and Criterion
  // (they rate), nor the hidden "great". Coreto has "family" at 0.5, which
  // is no tag of its own. Nor for Steven Spielberg (a name), "visceral" (a
  // tone) and "cassino" (the others barely have it). More of the Catálogo
  // has "family" than "small town", so it sets this title apart less.
  expect(await rowsOf(themed(), CHRISTMAS)).toEqual([
    [
      'Natal',
      [
        'A Ceia',
        'Meia na Lareira',
        'Presépio Vivo',
        'Trenó Emprestado',
        'Véspera Longa',
      ],
    ],
    [
      'cidade pequena',
      ['A Fábrica do Velhinho', 'Coreto', 'Praça da Matriz', 'Tios em Casa'],
    ],
    [
      'família',
      [
        'A Fábrica do Velhinho',
        'Meia na Lareira',
        'Praça da Matriz',
        'Rena de Pelúcia',
        'Tios em Casa',
        'Véspera Longa',
      ],
    ],
  ])
})

test('the titles of a row are in the order of the Parecido', async () => {
  const fixture = themed()
  const order = (await fixture.ok(similarTitles({ film: CHRISTMAS }))).map(
    ({ id }) => id,
  )
  for (const { films } of await fixture.ok(
    similarThemes({ film: CHRISTMAS }),
  )) {
    const ids = films.map(({ id }) => id)
    expect(ids).toEqual(order.filter((id) => ids.includes(id)))
  }
})

test('the tag of a row is one Explorar filters by', async () => {
  const fixture = themed()
  const [first] = await fixture.ok(similarThemes({ film: CHRISTMAS }))
  const { films } = await fixture.ok(
    browseCatalog({ include: { tags: [...first!.tags] } }),
  )
  expect(films.map(({ id }) => id)).toEqual(
    expect.arrayContaining([CHRISTMAS, ...first!.films.map(({ id }) => id)]),
  )
})

test('the rows by theme are followed by the ones of two or three together', async () => {
  // "A Música do Muro" has the three, but of the 40 people who tagged it none
  // said friendship. No combination takes "África" (3 people said it of this
  // title, and 60 said music), nor "fuga da prisão" beside "prisão": they are
  // one theme, so the 30 who said the first count for the second. And none
  // has two of the three: half its titles are in the row over it.
  const rows = await rowsOf(themed(), YARD)
  expect(rows.map(([label]) => label)).toEqual([
    'prisão',
    'música',
    'amizade',
    'África',
    'prisão, música, amizade',
  ])
  expect(rows.at(-1)![1]).toEqual([
    'Banda da Ala Sul',
    'Coral de Dentro',
    'Ensaio na Cadeia',
    'Violão Emprestado',
  ])
})

test('a painful subject makes no row, alone or with another, and Explorar still finds it', async () => {
  // "suicide" is as much this title's own as "friendship", and seven
  // titles like it have it: enough for a row, and for one with "música".
  const fixture = themed()
  const labels = (await rowsOf(fixture, YARD)).map(([label]) => label)
  expect(labels.filter((label) => label!.includes('suicídio'))).toEqual([])
  const { films } = await fixture.ok(
    browseCatalog({ include: { tags: ['suicide'] } }),
  )
  expect(films.map(({ id }) => id)).toEqual(
    expect.arrayContaining([YARD, 'tt9384221', 'tt9384230']),
  )
})

test('what only TMDB’s keywords say of a title makes rows together too', async () => {
  // A film, and 16 like it, with no genome and no tag of MovieLens: four
  // have the three keywords, and each two of them four more.
  const [prison, music, friendship] = ['prison', 'music', 'friendship']
  const said = [
    [prison, music, friendship],
    [prison, music],
    [prison, friendship],
    [music, friendship],
  ].flatMap((keywords, group) =>
    Array.from({ length: group === 0 ? 5 : 4 }, () => keywords),
  )
  const ids = said.map((_, n) => `tt938${4300 + n}`)
  const fixture = await withThemes(useFixture(), (catalog) => {
    appendFileSync(
      join(catalog, 'filmes.csv'),
      ids.map((id, n) => `${id},Muro ${n},2010,95,9000,7.5,film,\n`).join(''),
    )
    writeFileSync(
      join(catalog, 'palavras_chave_tmdb.csv'),
      `filme_id,palavra_id,palavra,fonte,data\n${said
        .flatMap((keywords, n) =>
          keywords.map(
            (word) => `${ids[n]},${word!.length},${word},TMDB,2026-11-20\n`,
          ),
        )
        .join('')}`,
    )
  })

  const rows = await rowsOf(fixture, ids[0]!)

  expect(rows.map(([label]) => label)).toContainEqual(
    expect.stringMatching(/, .*, /),
  )
})

test('a combination takes no theme that another of its own already says', async () => {
  const fixture = await withThemes(useFixture())
  const file = join(fixture.config, 'theme_rows.toml')
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace(
      'within = [',
      'within = [\n  ["música", "amizade"],',
    ),
  )
  expect((await rowsOf(fixture, YARD)).length).toBe(4)
})

test('a combination has a limit of rows of its own', async () => {
  const fixture = themed()
  const none = weightsWith(fixture, 'combined_rows = 5', 'combined_rows = 0')
  const rows = await fixture.ok(similarThemes({ film: YARD }), none)
  expect(rows.every(({ tags }) => tags.length === 1)).toBe(true)
  expect(rows.length).toBe(4)
})

test('the tags of a combination, all asked, are what Explorar filters by', async () => {
  const fixture = themed()
  const row = (await fixture.ok(similarThemes({ film: YARD }))).at(-1)!
  const { films } = await fixture.ok(
    browseCatalog({ include: { tags: [...row.tags] }, allTags: true }),
  )
  expect(films.map(({ id }) => id).sort()).toEqual(
    [YARD, ...row.films.map(({ id }) => id), 'tt9384225'].sort(),
  )
})

test('a Tag do modelo makes no row', async () => {
  const fixture = themed()
  expect(
    (await fixture.ok(similarTitles({ film: MODEL_ONLY }))).length,
  ).toBeGreaterThan(3)
  expect(await rowsOf(fixture, MODEL_ONLY)).toEqual([])
})

test('a title with too few alike has no rows', async () => {
  expect(await rowsOf(themed(), 'tt9006701')).toEqual([])
})

test('her Veto takes its title out of every row', async () => {
  const fixture = await withThemes(useFixture())
  await fixture.ok(
    personVeto({
      person: 'bruno',
      text: 'nunca mais',
      target: SLED,
      author: AUTHOR,
    }),
  )
  const titles = async (viewer?: string) =>
    (await rowsOf(fixture, CHRISTMAS, viewer))[0]![1]
  expect(await titles('bruno')).not.toContain('Trenó Emprestado')
  expect(await titles()).toContain('Trenó Emprestado')
})

test('a child has only what her age allows', async () => {
  const fixture = await withThemes(useFixture())
  const seenBy = async (viewer?: string) =>
    (await fixture.ok(similarThemes({ film: CHRISTMAS, viewer }))).flatMap(
      ({ films }) => films.map(({ id }) => id),
    )
  expect(await seenBy('teo')).toContain(SUPPER)
  await fixture.ok(
    childBirthYearSet({ person: 'teo', birthYear: 2016 }),
    {},
    { owner: 'bruno' },
  )
  expect(await seenBy('teo')).not.toContain(SUPPER)
  expect(await seenBy('bruno')).toContain(SUPPER)
})

test('a Veto and a child’s limit hold in the themes together too', async () => {
  const fixture = await withThemes(useFixture())
  const together = async (viewer?: string) =>
    (await rowsOf(fixture, YARD, viewer)).filter(([label]) =>
      label!.includes(', '),
    )
  await fixture.ok(
    childBirthYearSet({ person: 'teo', birthYear: 2016 }),
    {},
    { owner: 'bruno' },
  )
  // Of the four titles of the row, one is for 16: three are too few.
  expect(await together('teo')).toEqual([])
  expect((await rowsOf(fixture, YARD, 'teo')).length).toBeGreaterThan(0)
  expect(await together('bruno')).toHaveLength(1)
  await fixture.ok(
    personVeto({
      person: 'bruno',
      text: 'nunca mais',
      target: 'tt9384222',
      author: AUTHOR,
    }),
  )
  expect(await together('bruno')).toEqual([])
  expect(await together()).toHaveLength(1)
})

test('an id out of the Catálogo is unknown', async () => {
  const out = await themed().run(similarThemes({ film: 'tt0000000' }))
  expect(out).toMatchObject({ output: { error: { code: 'unknown_target' } } })
})
