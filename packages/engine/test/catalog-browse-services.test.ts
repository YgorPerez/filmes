// The Galeria's streaming filter (#559): under `services` the engine walks
// the other filters' result in the chosen order, asks each film's Brazilian
// offers (#478) and keeps the ones on a service by subscription, free or
// with ads, up to `[watch_providers] reach` films a page. Recorded TMDB
// offers (tests/fixture/gravacoes/tmdb): As Horas Lentas, the 13th most
// voted, is on Netflix by subscription, free on Pluto TV and only for rent
// or to buy on Apple TV; TMDB has no Brazilian offer of the others.
import { describe, expect, test } from 'vite-plus/test'
import {
  browseCatalog,
  browseOptions,
  type BrowseRequest,
  type Vars,
} from '../src/index.ts'
import { weightsWith } from './recommendation/support.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { RECORDINGS } from './sources/support.ts'

const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS } as const
const NETFLIX = 8
const PLUTO = 300
const APPLE = 2
const HOURS = 'tt9000104'

const browse = (fixture: Fixture, request: BrowseRequest, vars: Vars = TMDB) =>
  fixture.ok(browseCatalog(request), vars)

const reach = (fixture: Fixture, n: number): Vars => ({
  ...TMDB,
  ...weightsWith(fixture, 'reach = 200', `reach = ${n}`),
})

describe('a service filter', () => {
  test('keeps a film on the service by subscription or free', async () => {
    const fixture = useFixture()

    const netflix = await browse(fixture, { services: [NETFLIX] })
    const pluto = await browse(fixture, { services: [PLUTO] })

    expect(netflix.films.map((f) => f.id)).toEqual([HOURS])
    expect(pluto.films.map((f) => f.id)).toEqual([HOURS])
    expect(netflix.streaming).toEqual({ looked: 118, stopped: false })
    expect(netflix.next).toBeNull()
    expect(netflix.warnings).toEqual([])
  })

  test('a film only for rent or to buy on the service is out', async () => {
    const page = await browse(useFixture(), { services: [APPLE] })

    expect(page.films).toEqual([])
  })

  test('walks the other filters’ result, whose count stays the total', async () => {
    const fixture = useFixture()

    const page = await browse(fixture, {
      services: [NETFLIX],
      since: 2021,
      until: 2021,
    })
    const plain = await browse(fixture, { since: 2021, until: 2021 })

    expect(page.films.map((f) => f.id)).toEqual([HOURS])
    expect(page.total).toBe(plain.total)
    expect(page.streaming?.looked).toBe(plain.total)
  })

  test('stops at the reach, and the cursor goes on from the last film looked at', async () => {
    const fixture = useFixture()
    const vars = reach(fixture, 10)

    const first = await browse(fixture, { services: [NETFLIX] }, vars)
    const second = await browse(
      fixture,
      { services: [NETFLIX], cursor: first.next ?? undefined },
      vars,
    )

    expect(first.films).toEqual([])
    expect(first.streaming).toEqual({ looked: 10, stopped: true })
    expect(first.next).not.toBeNull()
    expect(second.films.map((f) => f.id)).toEqual([HOURS])
    expect(second.streaming).toEqual({ looked: 20, stopped: true })
  })

  test('a full page stops the walk at its last film', async () => {
    const fixture = useFixture()

    const page = await browse(fixture, { services: [NETFLIX], limit: 1 })
    const after = await browse(fixture, {
      services: [NETFLIX],
      limit: 1,
      cursor: page.next ?? undefined,
    })

    expect(page.films.map((f) => f.id)).toEqual([HOURS])
    expect(page.streaming).toEqual({ looked: 13, stopped: false })
    expect(after.films).toEqual([])
    expect(after.streaming).toEqual({ looked: 118, stopped: false })
    expect(after.next).toBeNull()
  })

  test('without the TMDB key it is off, with a warning', async () => {
    const fixture = useFixture()
    const plain = await browse(fixture, {}, {})

    const page = await browse(
      fixture,
      { services: [NETFLIX] },
      { FILMES_GRAVACOES: RECORDINGS },
    )

    expect(page.films).toEqual(plain.films)
    expect(page.streaming).toBeUndefined()
    expect(page.warnings).toEqual([
      'O filtro de streaming não vale agora: sem a chave do TMDB (FILMES_TMDB_CHAVE), não há como saber onde cada filme está.',
    ])
  })

  test('a service that is not a TMDB provider id fails', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(browseCatalog({ services: [0] }), TMDB)

    expect(outcome.exitCode).not.toBe(0)
    expect(outcome.output).toMatchObject({
      error: { code: 'invalid_usage' },
    })
  })
})

test('browseOptions lists the streaming services by TMDB provider id, each once', async () => {
  const options = await useFixture().ok(browseOptions)

  expect(options.services.slice(0, 3)).toEqual([
    { id: 8, name: 'Netflix' },
    { id: 119, name: 'Prime Video' },
    { id: 337, name: 'Disney+' },
  ])
  expect(new Set(options.services.map((s) => s.id)).size).toBe(
    options.services.length,
  )
})
