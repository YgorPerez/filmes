import { unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { afterEach, describe, expect, test, vi } from 'vite-plus/test'
import {
  accountShelves,
  type EngineServices,
  Fetch,
  makeEngine,
  refreshReleases,
  releases,
  type Releases,
  type Run,
  type Vars,
} from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import {
  cacheRows,
  OFFLINE,
  recordFailure,
  RECORDED,
  recordingsCopy,
} from './sources/support.ts'

// How the window of the Lançamentos is read and kept (spec #4076): no page
// waits for the hundreds of questions the shows take, and what TMDB only
// partly answered is never kept. Today is 2026-11-20.

const LUZES = 65001
const FEIRA_LIVRE = 65002

afterEach(() => {
  vi.restoreAllMocks()
})

const quiet = () => vi.spyOn(console, 'log').mockImplementation(() => {})

const cacheOf = (fixture: Fixture) => join(fixture.root, 'window-cache.sqlite')

/** An engine as the app has it, over `vars`, with one cache file for all. */
const engineOf = (
  fixture: Fixture,
  vars: Vars,
  network?: typeof globalThis.fetch,
) => {
  const engine = makeEngine({
    ...fixture.vars,
    ...vars,
    FILMES_CACHE: cacheOf(fixture),
  })
  const run = async <A, E>(
    effect: Effect.Effect<A, E, EngineServices | Run>,
    owner?: string,
  ) => {
    const outcome = await engine.run(
      network ? effect.pipe(Effect.provideService(Fetch, network)) : effect,
      owner === undefined ? {} : { owner },
    )
    if (outcome.exitCode !== 0)
      throw new Error(`not read: ${JSON.stringify(outcome.output)}`)
    return outcome.output
  }
  return { run, dispose: () => engine.dispose() }
}

const showsOf = ({ items }: Releases) =>
  items.filter((item) => item.kind !== 'film').map((item) => item.tmdbId)
const filmsOf = ({ items }: Releases) =>
  items.filter((item) => item.kind === 'film').map((item) => item.tmdbId)

const keptParts = (fixture: Fixture) =>
  cacheRows(cacheOf(fixture))
    .filter((row) => row['fonte'] === 'lancamentos')
    .map((row) => row['chave'])

describe('no page waits for the shows', () => {
  /** A TMDB with one film and `shows` premieres, which answers about shows only
   * once `open` is called. */
  const slowTmdb = (shows: number) => {
    const asked: string[] = []
    let together = 0
    let most = 0
    const gate = Promise.withResolvers<void>()
    const answers = (path: string, params: URLSearchParams): unknown => {
      if (path === '/3/discover/tv' && !params.has('air_date.gte'))
        return {
          total_pages: 1,
          results: Array.from({ length: shows }, (_, i) => ({
            id: 70001 + i,
            name: `Série ${i}`,
            first_air_date: '2026-11-18',
            popularity: 100 - i,
          })),
        }
      if (path === '/3/movie/now_playing')
        return {
          total_pages: 1,
          results: [
            {
              id: 71001,
              title: 'Filme',
              release_date: '2026-11-18',
              popularity: 5,
            },
          ],
        }
      return {}
    }
    const network: typeof globalThis.fetch = async (input) => {
      const url = new URL(input instanceof Request ? input.url : input)
      asked.push(url.pathname)
      if (/\/tv\b/.test(url.pathname)) {
        together++
        most = Math.max(most, together)
        await gate.promise
        together--
      }
      return new Response(
        JSON.stringify(answers(url.pathname, url.searchParams)),
      )
    }
    return { asked, network, open: gate.resolve, most: () => most }
  }
  const ONLINE = {
    ...OFFLINE,
    FILMES_GRAVACOES: undefined,
    FILMES_TMDB_CHAVE: 'k',
  }

  test('the first ones have the films, and one read for all brings the shows', async () => {
    const fixture = useFixture()
    const { asked, network, open, most } = slowTmdb(12)
    const { run, dispose } = engineOf(fixture, ONLINE, network)
    try {
      const first = await Promise.all([
        run(releases({})),
        run(releases({ sort: 'date' })),
        run(releases({ viewer: 'bruno' })),
      ])
      for (const page of first) {
        expect(filmsOf(page)).toEqual([71001])
        expect(showsOf(page)).toEqual([])
        expect(page.warnings).toEqual([])
      }

      open()

      await vi.waitFor(
        async () => expect(showsOf(await run(releases({})))).toHaveLength(12),
        { timeout: 10_000, interval: 20 },
      )
      const sheets = asked.filter((path) => path.endsWith('/external_ids'))
      expect(new Set(sheets).size).toBe(sheets.length)
      expect(most()).toBeLessThanOrEqual(4)
    } finally {
      open()
      await dispose()
    }
  })

  test('the next day a page has the last whole window while the new one is read', async () => {
    const fixture = useFixture()
    const day = engineOf(fixture, RECORDED)
    await day.run(refreshReleases)
    const whole = await day.run(releases({}))
    await day.dispose()
    expect(showsOf(whole)).toContain(LUZES)

    const { network, open } = slowTmdb(1)
    const next = engineOf(
      fixture,
      { ...ONLINE, FILMES_HOJE: '2026-11-21' },
      network,
    )
    try {
      expect(showsOf(await next.run(releases({})))).toEqual(showsOf(whole))
    } finally {
      open()
      await next.dispose()
    }
  })
})

describe('a window TMDB only partly answered is not kept', () => {
  test('of the films, however many times one home reads it', async () => {
    const fixture = useFixture()
    const recordings = recordingsCopy(fixture)
    const vars = { ...RECORDED, FILMES_GRAVACOES: recordings }
    recordFailure(recordings, 'tmdb', 'estreia-64006-BR', {
      motivo: 'HTTP 503',
    })
    quiet()
    const { run, dispose } = engineOf(fixture, vars)
    try {
      // The home reads it for the films' row and for the shows' one.
      await run(accountShelves('bruno'), 'bruno')
      expect(keptParts(fixture)).not.toContain('filmes-1')

      unlinkSync(join(recordings, 'tmdb/estreia-64006-BR.falha.json'))

      const { items } = await run(releases({}))
      expect(items.find((item) => item.tmdbId === 64006)?.date).toBe(
        '2026-11-20',
      )
      expect(keptParts(fixture)).toContain('filmes-1')
    } finally {
      await dispose()
    }
  })

  test('of the shows, and the last whole one stays', async () => {
    const fixture = useFixture()
    const recordings = recordingsCopy(fixture)
    const vars = { ...RECORDED, FILMES_GRAVACOES: recordings }
    const day = engineOf(fixture, vars)
    await day.run(refreshReleases)
    const whole = showsOf(await day.run(releases({})))
    await day.dispose()
    expect(whole).toHaveLength(4)

    recordFailure(recordings, 'tmdb', 'estreias-tv-servicos-BR', {
      motivo: 'HTTP 503',
    })
    // A week later, when the lists are asked again.
    const log = quiet()
    const next = engineOf(fixture, { ...vars, FILMES_HOJE: '2026-11-28' })
    try {
      expect(await next.run(refreshReleases)).toBe(false)
      expect(showsOf(await next.run(releases({})))).toEqual(whole)
      expect(JSON.stringify(log.mock.calls)).toContain('HTTP 503')

      unlinkSync(join(recordings, 'tmdb/estreias-tv-servicos-BR.falha.json'))

      expect(await next.run(refreshReleases)).toBe(true)
    } finally {
      await next.dispose()
    }
  })
})

test('a show with no IMDb id is asked about it again the next day', async () => {
  const fixture = useFixture()
  const recordings = recordingsCopy(fixture)
  const vars = { ...RECORDED, FILMES_GRAVACOES: recordings }
  const feiraOn = async (today: string) => {
    const { run, dispose } = engineOf(fixture, { ...vars, FILMES_HOJE: today })
    try {
      await run(refreshReleases)
      const { items } = await run(releases({}))
      return items.find((item) => item.tmdbId === FEIRA_LIVRE)?.filmId
    } finally {
      await dispose()
    }
  }
  expect(await feiraOn('2026-11-20')).toBeNull()

  writeFileSync(
    join(recordings, 'tmdb/externos-tv-65002.json'),
    JSON.stringify({ id: FEIRA_LIVRE, imdb_id: 'tt9408202' }),
  )
  writeFileSync(
    join(recordings, 'tmdb/extras-tv-65002.json'),
    JSON.stringify({ id: FEIRA_LIVRE, name: 'Feira Livre' }),
  )

  expect(await feiraOn('2026-11-21')).toBe('tt9408202')
})
