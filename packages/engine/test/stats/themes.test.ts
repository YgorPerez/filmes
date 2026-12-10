// The themes of the Estatísticas (#618, map #586): her films' own Tag
// Genome tags, by their pt-BR label, and the Climas, most watched and
// highest rated like the crew.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import { personCreate, personSeen, personStats } from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { weightsWith } from '../recommendation/support.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

const counts = (
  items: ReadonlyArray<{ readonly label: string; readonly films: number }>,
) => items.map((item) => [item.label, item.films])

/** Olga, who saw `films`. */
const olgaSaw = async (fixture: Fixture, films: ReadonlyArray<string>) => {
  await fixture.ok(personCreate({ name: 'Olga' }))
  for (const film of films)
    await fixture.ok(personSeen({ person: 'olga', film, author: AUTHOR }))
}

// Escrever Cartas, Mesa de Domingo, Rascunho and Quase Igual: family,
// writers and bittersweet at 0.6 or more (tests/fixture/catalogo/genoma.csv).
const FAMILY_FILMS = ['tt9006701', 'tt9006711', 'tt9006712', 'tt9006714']

// personStats themes:
test('a film counts for its own genome tags, by the pt-BR label', async () => {
  const fixture = useFixture()
  await olgaSaw(fixture, FAMILY_FILMS)

  const { themes } = await fixture.ok(
    personStats({ person: 'olga', period: 'all' }),
  )

  expect(counts(themes.tags.mostWatched)).toEqual([
    ['família', 4],
    ['agridoce', 3],
    ['escritores', 3],
  ])
  expect(themes.tags.mostWatched[0]?.key).toBe('family')
})

test('two tags of one pt-BR label are one theme, each film once (#1239)', async () => {
  const fixture = useFixture()
  await olgaSaw(fixture, FAMILY_FILMS)
  const file = join(fixture.config, 'tag_labels.toml')
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace(
      '[writers]\nlabel = "escritores"\n',
      '[writers]\nlabel = "família"\n',
    ),
  )

  const { themes } = await fixture.ok(
    personStats({ person: 'olga', period: 'all' }),
  )

  expect(counts(themes.tags.mostWatched)).toEqual([
    ['família', 4],
    ['agridoce', 3],
  ])
})

test('a tag that is not one of the film’s own does not count for it', async () => {
  const fixture = useFixture()
  await olgaSaw(fixture, FAMILY_FILMS)
  // Only the first own tag: family for each film (its 0.9 stands further
  // above family's mean than writers' 0.85 above writers'), so writers,
  // at 0.6 or more in three of them, counts for none.
  const vars = weightsWith(
    fixture,
    'genome_own_tags = 30',
    'genome_own_tags = 1',
  )

  const { themes } = await fixture.ok(
    personStats({ person: 'olga', period: 'all' }),
    vars,
  )

  expect(counts(themes.tags.mostWatched)).toEqual([['família', 4]])
})

test('a tag without a pt-BR label, or hidden, is left out', async () => {
  const fixture = useFixture()
  // Drama Juvenil: teen 0.95 and boring 0.8, which the file hides.
  await olgaSaw(fixture, [...FAMILY_FILMS, 'tt9005604'])
  const file = join(fixture.config, 'tag_labels.toml')
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace('[family]\nlabel = "família"\n', ''),
  )

  const { themes } = await fixture.ok(
    personStats({ person: 'olga', period: 'all' }),
  )

  expect(counts(themes.tags.mostWatched)).toEqual([
    ['agridoce', 3],
    ['escritores', 3],
    ['adolescentes', 1],
  ])
})

test('the Climas count by the test of "só de um Clima"', async () => {
  const fixture = useFixture()
  // tt9006702 is a Comedy (pra rir); tt9001103 has feel-good 0.85 as its
  // own tag (leve) and suspense, which does not make it tenso: tenso keeps
  // only the IMDb Thriller.
  await olgaSaw(fixture, ['tt9006702', 'tt9006713', 'tt9001103'])

  const { themes } = await fixture.ok(
    personStats({ person: 'olga', period: 'all' }),
  )

  expect(counts(themes.moods.mostWatched)).toEqual([
    ['pra rir', 2],
    ['leve', 1],
  ])
  expect(themes.moods.highestRated).toEqual([])
})

test('a Pessoa without Já vistos has no themes', async () => {
  const fixture = useFixture()
  await fixture.ok(personCreate({ name: 'Olga' }))

  const { themes } = await fixture.ok(
    personStats({ person: 'olga', period: 'all' }),
  )

  expect(themes).toEqual({
    tags: { mostWatched: [], highestRated: [] },
    moods: { mostWatched: [], highestRated: [] },
  })
})
