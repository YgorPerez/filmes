import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import { personState } from '../../src/index.ts'
import { ROOT, suiteFixture, useFixture, type Fixture } from '../fixture.ts'
import { titledCatalog } from '../titled-catalog.ts'
import { engineRecommendation, evidenceOf, film } from './support.ts'

const all = (fixture: Fixture, count = 100, vars = {}) =>
  engineRecommendation(fixture, { attendees: ['dono'], count }, vars)

describe('genre labels in the content path', () => {
  test('a genre with only an English label says it in Portuguese where the tags have it (#1034)', async () => {
    const fixture = useFixture()
    const entities = readFileSync(
      join(ROOT, 'tests/fixture/catalogo/entidades.csv'),
      'utf8',
    ).replace('Q9001904,faroeste', 'Q9001904,western film')
    expect(entities).toContain('Q9001904,western film')
    const vars = await titledCatalog(fixture, {
      files: { 'entidades.csv': entities },
    })

    const [line] = evidenceOf(await all(fixture, 100, vars), 'Poeira', 'bruno')

    expect(line?.[0]).toMatch(/^do gênero faroeste, como 4 filmes/u)
  })

  /** Poeira's genre as `label`, with only an English label on Wikidata. */
  const englishGenre = async (fixture: Fixture, label: string) => {
    const read = (name: string) =>
      readFileSync(join(ROOT, 'tests/fixture/catalogo', name), 'utf8')
    return titledCatalog(fixture, {
      files: {
        'entidades.csv': read('entidades.csv').replace(
          'Q9001904,faroeste',
          `Q9001904,${label}`,
        ),
        'rotulos_wikidata.csv': `${read('rotulos_wikidata.csv')}Q9001904,,${label},,\n`,
      },
    })
  }

  test('a genre with only an English label takes its words from genre_labels.toml (#1058)', async () => {
    const fixture = useFixture()
    const vars = await englishGenre(fixture, 'psychological thriller film')

    const [line] = evidenceOf(await all(fixture, 100, vars), 'Poeira', 'bruno')

    expect(line?.[0]).toMatch(/^do gênero thriller psicológico, como 4/u)
  })

  const acidWestern = suiteFixture(async (fixture) => {
    const before = film(await all(fixture), 'Poeira')
    const vars = await englishGenre(fixture, 'acid western film')
    const after = film(await all(fixture, 100, vars), 'Poeira')
    await fixture.ok(
      personState({
        person: 'bruno',
        text: 'adoro esses faroestes',
        target: 'Q9001904',
        reaction: 'like',
      }),
      vars,
    )

    const declared = evidenceOf(
      await all(fixture, 100, vars),
      'Poeira',
      'bruno',
    )
    return { before, after, declared }
  })

  test('a genre with no Portuguese words still counts, with no line (#1058)', () => {
    const { before, after } = acidWestern()

    expect(before.evidence['bruno']?.[0]?.text).toMatch(/^do gênero faroeste/u)
    expect(after.evidence['bruno']).toEqual([])
    expect(after.utility['bruno']).toBe(before.utility['bruno'])
  })

  test('a Declarado about a genre with no Portuguese words leaves the genre out (#1058)', () => {
    const [line] = acidWestern().declared

    expect(line?.[0]).toBe('disse "adoro esses faroestes"')
  })
})
