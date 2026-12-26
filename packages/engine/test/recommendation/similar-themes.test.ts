import {
  appendFileSync,
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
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
import { ROOT, suiteFixture, useFixture, type Fixture } from '../fixture.ts'

// The Parecidos of a title in rows by theme (#3842), over the films of
// `tests/fixture/theme_rows` (LEIAME.md, "Linhas por tema").

const CHRISTMAS = 'tt9384200'
const SUPPER = 'tt9384201'
const SLED = 'tt9384202'
const MODEL_ONLY = 'tt9384211'
const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

const withThemes = async (fixture: Fixture): Promise<Fixture> => {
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
  await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })
  return fixture
}

const themed = suiteFixture(withThemes)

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
    browseCatalog({ include: { tags: [first!.tag] } }),
  )
  expect(films.map(({ id }) => id)).toEqual(
    expect.arrayContaining([CHRISTMAS, ...first!.films.map(({ id }) => id)]),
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

test('an id out of the Catálogo is unknown', async () => {
  const out = await themed().run(similarThemes({ film: 'tt0000000' }))
  expect(out).toMatchObject({ output: { error: { code: 'unknown_target' } } })
})
