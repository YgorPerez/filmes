import { DatabaseSync } from 'node:sqlite'
import { describe, expect, test } from 'vite-plus/test'
import {
  browseCatalog,
  browseCount,
  type BrowseRequest,
  browseTags,
  facetPage,
  type FacetRef,
  findTags,
  makeEngine,
} from '../src/index.ts'
import { type Fixture, useFixture } from './fixture.ts'
import { watch } from './social/watch.ts'

// The page of a studio, a country or an original language (#3817): its header, and Explorar's reads narrowed to it.

const BRASIL: FacetRef = { kind: 'country', id: 'Q9055401' }
const AURORA: FacetRef = { kind: 'studio', id: 'Q9055807' }

/** Suíça twice, as `config/origins.toml` joins it. */
const useVariant = () => {
  const fixture = useFixture()
  const db = new DatabaseSync(fixture.database)
  for (const [id, label, film] of [
    ['Q39', 'Suíça', 'tt9000101'],
    ['Q80282', 'Switzerland', 'tt9000102'],
  ] as const) {
    db.prepare('INSERT INTO entidades (id, rotulo) VALUES (?, ?)').run(
      id,
      label,
    )
    db.prepare(
      'UPDATE main_countries SET country_id = ? WHERE film_id = ?',
    ).run(id, film)
  }
  db.close()
  return fixture
}

const idsOf = async (fixture: Fixture, request: BrowseRequest) =>
  (await fixture.ok(browseCatalog({ kind: 'all', ...request }))).films
    .map(({ id }) => id)
    .sort()

describe('the page an address opens', () => {
  test('a variant opens the page of the whole, with the titles the filter finds', async () => {
    const fixture = useVariant()
    const variant: FacetRef = { kind: 'country', id: 'Q80282' }

    expect(await fixture.ok(facetPage(variant))).toMatchObject({
      kind: 'country',
      id: 'Q39',
      total: 2,
    })
    const titles = await idsOf(fixture, { within: variant })
    expect(titles).toEqual(['tt9000101', 'tt9000102'])
    expect(titles).toEqual(
      await idsOf(fixture, { include: { countries: ['Q39'] } }),
    )
  })

  test('a language opens its page by name, as a title', async () => {
    expect(
      await useFixture().ok(facetPage({ kind: 'language', id: 'Q5146' })),
    ).toMatchObject({ name: 'Português', total: 13 })
  })

  test.for([
    { kind: 'studio', id: 'Q9055401' },
    { kind: 'country', id: 'Q999999999' },
    { kind: 'language', id: 'inglês' },
  ] satisfies FacetRef[])('$kind $id is no page', async (facet) => {
    const outcome = await useFixture().run(facetPage(facet))

    expect(outcome.output).toMatchObject({ error: { code: 'unknown_target' } })
  })
})

describe('the counts of a page', () => {
  test('counts the whole page and what she saw, and nothing of anyone for a visitor', async () => {
    const fixture = useFixture()

    expect(await fixture.ok(facetPage({ ...BRASIL, viewer: 'iara' }))).toEqual({
      kind: 'country',
      id: 'Q9055401',
      name: 'Brasil',
      total: 3,
      shows: 0,
      seen: 1,
    })
    expect((await fixture.ok(facetPage(BRASIL))).seen).toBeNull()
  })

  test('says what she saw as soon as she sees it', async () => {
    const { vars } = useFixture()
    const engine = makeEngine(vars)
    const seen = async () => {
      const { output } = await engine.run(
        facetPage({ ...AURORA, viewer: 'bruno' }),
        { owner: 'bruno' },
      )
      return (output as { seen: number }).seen
    }
    try {
      expect(await seen()).toBe(0)
      await engine.run(watch('bruno', { film: 'tt9055801', rating: 8 }), {
        owner: 'bruno',
      })
      expect(await seen()).toBe(1)
    } finally {
      await engine.dispose()
    }
  })

  test('counts only what an age rating lets in', async () => {
    const fixture = useFixture()

    expect((await fixture.ok(facetPage(AURORA))).total).toBe(1)
    expect(
      (await fixture.ok(facetPage({ ...AURORA, maxAgeRating: '12' }))).total,
    ).toBe(0)
  })
})

describe("Explorar's reads inside a page", () => {
  test('a filter of the same field narrows the page and does not widen it', async () => {
    const fixture = useFixture()
    const request = {
      kind: 'all',
      within: BRASIL,
      include: { countries: ['Q9055402'] },
    } as const

    expect(await idsOf(fixture, request)).toEqual([])
    expect(await fixture.ok(browseCount(request))).toEqual({ total: 0 })
  })

  test('the tags offered and found are of its titles', async () => {
    const fixture = useFixture()
    const everywhere = await fixture.ok(browseTags({ kind: 'all' }))
    const here = await fixture.ok(browseTags({ kind: 'all', within: AURORA }))

    expect(here.total).toBeLessThan(everywhere.total)
    const outside = everywhere.top.find(
      ({ name }) =>
        !here.groups.some(({ tags }) => tags.some((tag) => tag.name === name)),
    )!
    const search = { kind: 'all', query: outside.name } as const
    expect(await fixture.ok(findTags(search))).not.toEqual([])
    expect(await fixture.ok(findTags({ ...search, within: AURORA }))).toEqual(
      [],
    )
  })
})
