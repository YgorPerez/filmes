// The Galeria's title search (#1477): `q` keeps the films one of whose
// titles has it, by the Catálogo search's index, with every other filter,
// and the page names the people the search finds.
import { describe, expect, test } from 'vite-plus/test'
import { browseCatalog, browseCount } from '../src/index.ts'
import { useFixture } from './fixture.ts'
import { titledCatalog } from './titled-catalog.ts'

describe('a title query', () => {
  test('finds a film by its Brazilian or its original title', async () => {
    const fixture = useFixture()
    const vars = await titledCatalog(fixture, {
      originals: { tt9000102: 'Low Tide' },
      titles: [['tt9000102', 'O Poderoso Chefão', 'IMDb BR']],
    })

    const br = await fixture.ok(browseCatalog({ q: 'chefao' }), vars)
    const original = await fixture.ok(browseCatalog({ q: 'LOW TIDE' }), vars)

    for (const page of [br, original]) {
      expect(page.films.map((f) => f.id)).toEqual(['tt9000102'])
      expect(page.total).toBe(1)
      expect(page.next).toBeNull()
    }
  })

  test('goes with the other filters, in the page order', async () => {
    const fixture = useFixture()

    const all = await fixture.ok(browseCatalog({ q: 'mare', sort: 'title' }))
    const romance = await fixture.ok(
      browseCatalog({ q: 'mare', genres: ['Romance'] }),
    )
    const counted = await fixture.ok(
      browseCount({ q: 'mare', genres: ['Romance'] }),
    )

    expect(all.films.map((f) => f.title)).toEqual([
      'A Casa das Marés',
      'Maré Baixa',
      'Maré Cheia',
    ])
    expect(all.total).toBe(3)
    expect(romance.films.map((f) => f.id)).toEqual(['tt9000102'])
    expect(counted).toEqual({ total: 1 })
  })

  test('with no hit, an empty page and no people', async () => {
    const fixture = useFixture()

    const page = await fixture.ok(browseCatalog({ q: 'xyzzy' }))

    expect(page).toEqual({ films: [], next: null, total: 0, people: [] })
  })

  test('under 2 letters is ignored', async () => {
    const fixture = useFixture()

    const page = await fixture.ok(browseCatalog({ q: ' é ' }))

    expect(page.total).toBe(120)
    expect(page.people).toBeUndefined()
  })

  test('names the people it finds, each with their main role', async () => {
    const fixture = useFixture()

    const helena = await fixture.ok(browseCatalog({ q: 'helena prado' }))
    const ana = await fixture.ok(browseCatalog({ q: 'ana ruiz' }))

    expect(helena.people).toEqual([
      { id: 'Q9000001', name: 'Helena Prado', role: 'director' },
    ])
    expect(helena.total).toBe(0)
    expect(ana.people).toEqual([
      { id: 'Q9001901', name: 'Ana Ruiz', role: 'writer' },
    ])
  })
})
