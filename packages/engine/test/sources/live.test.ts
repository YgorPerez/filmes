import { Effect, Fiber } from 'effect'
import { TestClock } from 'effect/testing'
import { describe, expect, test } from 'vite-plus/test'
import {
  DoesTheDogDie,
  Fetch,
  findTopic,
  Omdb,
  Tmdb,
  makeEngine,
  Run,
  filmCard,
  filmCards,
  recommendSession,
  billboard,
} from '../../src/index.ts'
import {
  engineRecommendation,
  film,
  titles,
} from '../recommendation/support.ts'
import { suiteFixture, useFixture } from '../fixture.ts'
import {
  cacheRows,
  withWarnings,
  OFFLINE,
  RECORDED,
  RECORDINGS,
  recordFailure,
  recording,
  recordingsCopy,
} from './support.ts'
import { join } from 'node:path'
import { existsSync, rmSync, writeFileSync } from 'node:fs'

const ageRating = (imdbId: string) =>
  Effect.flatMap(Effect.service(Omdb), (omdb) => omdb.ageRating(imdbId))

// Live

// The on-demand sources over the network, with a fake `fetch` in place of
// the network (no test leaves the machine) and a `TestClock` for the pauses
// between tries: what each API is asked, how its answers and failures are
// read, the 2 s and 4 s backoff and the 10 s timeout.

interface Call {
  readonly url: string
  readonly headers: Readonly<Record<string, string>>
  /** The test clock's time when it was made, in ms. */
  readonly at: number
}

type Answer = Response | Promise<Response>

/** A `fetch` that answers with `answer` and keeps every call. */
const fakeFetch = (
  answer: (url: string, call: number, signal: AbortSignal) => Answer,
  now: () => number = () => 0,
) => {
  const calls: Call[] = []
  const fetch = (input: string | URL | Request, init?: RequestInit) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url
    calls.push({
      url,
      headers: { ...(init?.headers as Record<string, string>) },
      at: now(),
    })
    return Promise.resolve(
      answer(url, calls.length, init?.signal ?? new AbortController().signal),
    )
  }
  return { fetch: fetch as typeof globalThis.fetch, calls }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status })

const KEYS = {
  FILMES_OMDB_CHAVE: 'omdb-key',
  FILMES_DDD_CHAVE: 'ddd-key',
  FILMES_TMDB_CHAVE: 'tmdb-key',
} as const

const OMDB_OUT = (reason: string) =>
  `OMDb não respondeu (${reason}); filmes sem classificação local saem da Sessão com criança`

/** Runs `effect` with `fetch` as the network. */
const over =
  (fetch: typeof globalThis.fetch) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.provideService(effect, Fetch, fetch)

describe('OMDb', () => {
  test('asks by IMDb id with the key, and caches the answer', async () => {
    const fixture = useFixture()
    const net = fakeFetch(() =>
      json({ Title: 'Vento Norte', Rated: ' PG ', Response: 'True' }),
    )

    const first = await fixture.ok(
      over(net.fetch)(ageRating('tt9000302')),
      KEYS,
    )
    const again = await fixture.ok(
      over(net.fetch)(ageRating('tt9000302')),
      KEYS,
    )

    expect(first).toEqual({
      rated: 'PG',
      date: '2026-11-20',
      factId: 'omdb:tt9000302',
    })
    expect(again).toEqual(first)
    expect(net.calls).toEqual([
      {
        url: 'https://www.omdbapi.com/?i=tt9000302&apikey=omdb-key',
        headers: { Accept: 'application/json', 'User-Agent': 'filmes' },
        at: 0,
      },
    ])
  })

  test('"Movie not found!" and a 404 leave only that film without a rating', async () => {
    const fixture = useFixture()
    const net = fakeFetch((url) =>
      url.includes('tt1')
        ? json({ Response: 'False', Error: 'Movie not found!' })
        : new Response('', { status: 404 }),
    )

    const answer = await fixture.ok(
      over(net.fetch)(
        withWarnings(Effect.all([ageRating('tt1'), ageRating('tt2')])),
      ),
      KEYS,
    )

    expect(answer).toEqual({ value: [undefined, undefined], warnings: [] })
    expect(
      cacheRows(join(fixture.root, 'filmes-cache.sqlite')).map(
        (row) => row['corpo'],
      ),
    ).toEqual([
      { Response: 'False', Error: 'Movie not found!' },
      { Response: 'False', Error: 'Movie not found!' },
    ])
  })
})

describe('OMDb', () => {
  test.each(['Invalid API key!', 'Request limit reached!'])(
    '"%s" switches OMDb off at once, for every film',
    async (error) => {
      const fixture = useFixture()
      const net = fakeFetch(() => json({ Response: 'False', Error: error }))

      const answer = await fixture.ok(
        over(net.fetch)(
          withWarnings(Effect.all([ageRating('tt1'), ageRating('tt2')])),
        ),
        KEYS,
      )

      expect(answer).toEqual({
        value: [undefined, undefined],
        warnings: [OMDB_OUT(error)],
      })
      expect(net.calls).toHaveLength(1)
      expect(cacheRows(join(fixture.root, 'filmes-cache.sqlite'))).toEqual([])
    },
  )

  test('a body that is not JSON is not tried again', async () => {
    const fixture = useFixture()
    const net = fakeFetch(() => new Response('<html>', { status: 200 }))

    const answer = await fixture.ok(
      over(net.fetch)(withWarnings(ageRating('tt1'))),
      KEYS,
    )

    expect(answer).toEqual({
      value: undefined,
      warnings: [OMDB_OUT('resposta não é JSON')],
    })
    expect(net.calls).toHaveLength(1)
  })

  test('another 4xx is not tried again', async () => {
    const fixture = useFixture()
    const net = fakeFetch(() => new Response('', { status: 401 }))

    const answer = await fixture.ok(
      over(net.fetch)(withWarnings(ageRating('tt1'))),
      KEYS,
    )

    expect(answer).toEqual({
      value: undefined,
      warnings: [OMDB_OUT('HTTP 401')],
    })
    expect(net.calls).toHaveLength(1)
  })
})

/** Runs `effect` in a fiber and moves the test clock a second at a time
 * until it ends; `fetch` stamps each call with the test clock's time. */
const withBackoff = <A, E, R>(
  answer: (url: string, call: number, signal: AbortSignal) => Answer,
  effect: Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const clock = yield* TestClock.testClockWith(Effect.succeed)
    const net = fakeFetch(answer, () => clock.currentTimeMillisUnsafe())
    const fiber = yield* Effect.forkChild(over(net.fetch)(withWarnings(effect)))
    for (
      let second = 0;
      second < 60 && fiber.pollUnsafe() === undefined;
      second++
    )
      yield* TestClock.adjust('1 second')
    const result = yield* Fiber.join(fiber)
    return { ...result, at: net.calls.map((call) => call.at) }
  }).pipe(Effect.provide(TestClock.layer()))

describe('transient failures', () => {
  test.each([503, 500, 429])(
    'HTTP %s is tried three times, 2 s and then 4 s apart',
    async (status) => {
      const fixture = useFixture()

      const answer = await fixture.ok(
        withBackoff(() => new Response('', { status }), ageRating('tt1')),
        KEYS,
      )

      expect(answer).toEqual({
        value: undefined,
        warnings: [OMDB_OUT(`HTTP ${status}`)],
        at: [0, 2000, 6000],
      })
    },
  )

  test('a try that succeeds ends the wait, and its answer is cached', async () => {
    const fixture = useFixture()

    const answer = await fixture.ok(
      withBackoff(
        (_, call) =>
          call < 3
            ? new Response('', { status: 502 })
            : json({ Response: 'True', Rated: 'R' }),
        ageRating('tt1'),
      ),
      KEYS,
    )

    expect(answer).toEqual({
      value: { rated: 'R', date: '2026-11-20', factId: 'omdb:tt1' },
      warnings: [],
      at: [0, 2000, 6000],
    })
  })
})

describe('transient failures', () => {
  test('a dropped connection is transient, and the warning names its cause', async () => {
    const fixture = useFixture()
    const refused = () =>
      Promise.reject(
        new TypeError('fetch failed', {
          cause: new Error('connect ECONNREFUSED 127.0.0.1:443'),
        }),
      )

    const answer = await fixture.ok(
      withBackoff(refused, ageRating('tt1')),
      KEYS,
    )

    expect(answer).toEqual({
      value: undefined,
      warnings: [OMDB_OUT('connect ECONNREFUSED 127.0.0.1:443')],
      at: [0, 2000, 6000],
    })
  })

  test('a request gets 10 s, and then it is a transient failure', async () => {
    const fixture = useFixture()
    const aborted: boolean[] = []
    const hang = (_: string, __: number, signal: AbortSignal) =>
      new Promise<Response>((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          aborted.push(true)
          reject(new Error('aborted'))
        })
      })

    const answer = await fixture.ok(withBackoff(hang, ageRating('tt1')), KEYS)

    expect(answer).toEqual({
      value: undefined,
      warnings: [OMDB_OUT('timed out')],
      at: [0, 12000, 26000],
    })
    expect(aborted).toEqual([true, true, true])
  })
})

describe('Does the Dog Die', () => {
  test('searches by IMDb id, then reads the film page, with the key in a header', async () => {
    const fixture = useFixture()
    const page = {
      item: { id: 7105 },
      topicItemStats: [
        {
          topic: {
            id: 153,
            name: 'a dog dies',
            doesName: 'Does the dog die',
          },
          yesSum: '3',
          noSum: null,
        },
        { topic: { id: 154 }, yesSum: 9, noSum: 9 },
      ],
    }
    const net = fakeFetch((url) =>
      url.includes('dddsearch')
        ? json({ items: [{ id: 7105 }, { id: 1 }] })
        : json(page),
    )

    const topics = await fixture.ok(
      over(net.fetch)(
        Effect.flatMap(Effect.service(DoesTheDogDie), (ddd) =>
          ddd.topics('tt9000105'),
        ),
      ),
      KEYS,
    )

    expect(topics && findTopic(topics, 'a dog dies')).toEqual({
      name: 'a dog dies',
      yes: 3,
      no: 0,
    })
    expect(topics?.byKey.size).toBe(3)
    expect(
      net.calls.map(({ url, headers }) => [url, headers['X-API-KEY']]),
    ).toEqual([
      ['https://www.doesthedogdie.com/dddsearch?imdb=tt9000105', 'ddd-key'],
      ['https://www.doesthedogdie.com/media/7105', 'ddd-key'],
    ])
  })
})

describe('Does the Dog Die', () => {
  test.each([
    ['no item', () => json({ items: [] })],
    ['a 404', () => new Response('', { status: 404 })],
  ])('%s is a film without topics, cached as {}', async (_, answer) => {
    const fixture = useFixture()
    const net = fakeFetch(answer)

    const topics = await fixture.ok(
      over(net.fetch)(
        Effect.flatMap(Effect.service(DoesTheDogDie), (ddd) =>
          ddd.topics('tt1'),
        ),
      ),
      KEYS,
    )

    expect(topics).toBeUndefined()
    expect(net.calls).toHaveLength(1)
    expect(
      cacheRows(join(fixture.root, 'filmes-cache.sqlite')).map(
        (row) => row['corpo'],
      ),
    ).toEqual([{}])
  })

  test('a page that 404s after the search is a film without topics', async () => {
    const fixture = useFixture()
    const net = fakeFetch((url) =>
      url.includes('dddsearch')
        ? json({ items: [{ id: 5 }] })
        : new Response('', { status: 404 }),
    )

    const topics = await fixture.ok(
      over(net.fetch)(
        Effect.flatMap(Effect.service(DoesTheDogDie), (ddd) =>
          ddd.topics('tt1'),
        ),
      ),
      KEYS,
    )

    expect(topics).toBeUndefined()
    expect(net.calls).toHaveLength(2)
  })
})

/** One page of a TMDB search, of `total`. */
const tmdbPage = (n: number, total: number) =>
  json({
    page: n,
    total_pages: total,
    results: [{ id: n * 10 }, { id: n * 10 + 1 }],
  })

describe('TMDB', () => {
  test('a search reads every page into one cached entry, with a v3 key in the query', async () => {
    const fixture = useFixture()
    const net = fakeFetch((url) =>
      tmdbPage(Number(new URL(url).searchParams.get('page') ?? 1), 3),
    )

    const films = await fixture.ok(
      over(net.fetch)(
        Effect.flatMap(Effect.service(Tmdb), (tmdb) =>
          tmdb.movies('Ação & Reação', 2020),
        ),
      ),
      KEYS,
    )

    expect(films).toEqual([10, 11, 20, 21, 30, 31].map((id) => ({ id })))
    const base =
      'https://api.themoviedb.org/3/search/movie?query=A%C3%A7%C3%A3o+%26+Rea%C3%A7%C3%A3o&primary_release_year=2020&include_adult=false&api_key=tmdb-key'
    expect(net.calls.map((call) => call.url)).toEqual([
      base,
      `${base}&page=2`,
      `${base}&page=3`,
    ])
    expect(net.calls[0]?.headers['Authorization']).toBeUndefined()
    const [row] = cacheRows(join(fixture.root, 'filmes-cache.sqlite'))
    expect(row?.['chave']).toMatch(/^filme-acao-reacao-2020-[0-9a-f]{12}$/)
    expect(row?.['expira_em']).toBe('2027-05-21')
  })
})

describe('TMDB', () => {
  test('a v4 token goes in the Authorization header', async () => {
    const fixture = useFixture()
    const token = 'eyJ'.padEnd(41, 'x')
    const net = fakeFetch(() => json({ id: 9101, imdb_id: 'tt9000303' }))

    const imdb = await fixture.ok(
      over(net.fetch)(
        Effect.flatMap(Effect.service(Tmdb), (tmdb) => tmdb.imdbId(9101)),
      ),
      { ...KEYS, FILMES_TMDB_CHAVE: token },
    )

    expect(imdb).toBe('tt9000303')
    expect(net.calls).toEqual([
      {
        url: 'https://api.themoviedb.org/3/movie/9101/external_ids?',
        headers: {
          Accept: 'application/json',
          'User-Agent': 'filmes',
          Authorization: `Bearer ${token}`,
        },
        at: 0,
      },
    ])
  })
})

describe('TMDB', () => {
  test('a failed later page fails the whole search', async () => {
    const fixture = useFixture()
    const net = fakeFetch((url) =>
      url.includes('page=2')
        ? new Response('', { status: 400 })
        : tmdbPage(1, 2),
    )

    const answer = await fixture.ok(
      over(net.fetch)(
        withWarnings(
          Effect.flatMap(Effect.service(Tmdb), (tmdb) =>
            tmdb.series('Gambito', 2020),
          ),
        ),
      ),
      KEYS,
    )

    expect(answer.value).toBeUndefined()
    expect(answer.warnings).toEqual([
      'TMDB não respondeu (HTTP 400); o que o Wikidata não resolveu fica na fila; Procurar de novo, no fim dela, pergunta ao TMDB outra vez',
    ])
    expect(net.calls[0]?.url).toContain(
      '/search/tv?query=Gambito&first_air_date_year=2020',
    )
  })

  test('an empty later page adds nothing', async () => {
    const fixture = useFixture()
    const net = fakeFetch((url) =>
      url.includes('page=2') ? json({}) : tmdbPage(1, 2),
    )

    const films = await fixture.ok(
      over(net.fetch)(
        Effect.flatMap(Effect.service(Tmdb), (tmdb) =>
          tmdb.movies('Eco', 2021),
        ),
      ),
      KEYS,
    )

    expect(films).toEqual([{ id: 10 }, { id: 11 }])
  })
})

describe('TMDB', () => {
  test('the card asks /find in pt-BR, and warns as the card', async () => {
    const fixture = useFixture()
    const net = fakeFetch(() => new Response('', { status: 400 }))

    const answer = await fixture.ok(
      over(net.fetch)(
        withWarnings(
          Effect.flatMap(Effect.service(Tmdb), (tmdb) =>
            tmdb.card('tt9000104'),
          ),
        ),
      ),
      KEYS,
    )

    expect(answer).toEqual({
      value: { poster: null, titlePt: null, overview: null },
      warnings: [
        'TMDB não respondeu (HTTP 400); os filmes saem sem capa, sem título em português e sem sinopse',
      ],
    })
    expect(net.calls.map((call) => call.url)).toEqual([
      'https://api.themoviedb.org/3/find/tt9000104?external_source=imdb_id&language=pt-BR&api_key=tmdb-key',
    ])
  })

  test('a 404 for the details is a film without a runtime', async () => {
    const fixture = useFixture()
    const net = fakeFetch(() => new Response('', { status: 404 }))

    const runtime = await fixture.ok(
      over(net.fetch)(
        Effect.flatMap(Effect.service(Tmdb), (tmdb) => tmdb.runtime(1)),
      ),
      KEYS,
    )

    expect(runtime).toBeUndefined()
    expect(net.calls.map((call) => call.url)).toEqual([
      'https://api.themoviedb.org/3/movie/1?api_key=tmdb-key',
    ])
  })

  test('the trailer reads the TMDB id from the pt-BR /find, then asks for its videos', async () => {
    const fixture = useFixture()
    const net = fakeFetch((url) =>
      url.includes('/find/')
        ? json({ movie_results: [{ id: 9104 }] })
        : json({
            id: 9104,
            results: [
              {
                iso_639_1: 'en',
                key: 'enTrailer01',
                site: 'YouTube',
                type: 'Trailer',
                official: true,
              },
            ],
          }),
    )

    const trailer = await fixture.ok(
      over(net.fetch)(
        Effect.flatMap(Effect.service(Tmdb), (tmdb) =>
          tmdb.trailer('tt9000104'),
        ),
      ),
      KEYS,
    )

    expect(trailer).toBe('https://www.youtube.com/watch?v=enTrailer01')
    expect(net.calls.map((call) => call.url)).toEqual([
      'https://api.themoviedb.org/3/find/tt9000104?external_source=imdb_id&language=pt-BR&api_key=tmdb-key',
      'https://api.themoviedb.org/3/movie/9104/videos?language=pt-BR&include_video_language=pt%2Cen&api_key=tmdb-key',
    ])
  })

  test('a film TMDB does not find asks for no videos', async () => {
    const fixture = useFixture()
    const net = fakeFetch(() => json({ movie_results: [] }))

    const trailer = await fixture.ok(
      over(net.fetch)(
        Effect.flatMap(Effect.service(Tmdb), (tmdb) =>
          tmdb.trailer('tt9000104'),
        ),
      ),
      KEYS,
    )

    expect(trailer).toBeNull()
    expect(net.calls).toHaveLength(1)
  })

  test('the synopsis is the pt-BR overview, with no other request', async () => {
    const fixture = useFixture()
    const net = fakeFetch(() =>
      json({ movie_results: [{ id: 9104, overview: ' Uma relojoeira. ' }] }),
    )

    const synopsis = await fixture.ok(
      over(net.fetch)(
        Effect.flatMap(Effect.service(Tmdb), (tmdb) =>
          tmdb.synopsis('tt9000104'),
        ),
      ),
      KEYS,
    )

    expect(synopsis).toEqual({ text: 'Uma relojoeira.', language: 'pt' })
    expect(net.calls).toHaveLength(1)
  })

  test('without a pt-BR overview, the synopsis is the English one of the film the /find gave', async () => {
    const fixture = useFixture()
    const net = fakeFetch((url) =>
      url.includes('/find/')
        ? json({ movie_results: [{ id: 9104, overview: '' }] })
        : json({ id: 9104, overview: 'A watchmaker finds out.' }),
    )

    const synopsis = await fixture.ok(
      over(net.fetch)(
        Effect.flatMap(Effect.service(Tmdb), (tmdb) =>
          tmdb.synopsis('tt9000104'),
        ),
      ),
      KEYS,
    )

    expect(synopsis).toEqual({
      text: 'A watchmaker finds out.',
      language: 'en',
    })
    expect(net.calls.map((call) => call.url)).toEqual([
      'https://api.themoviedb.org/3/find/tt9000104?external_source=imdb_id&language=pt-BR&api_key=tmdb-key',
      'https://api.themoviedb.org/3/movie/9104?language=en-US&api_key=tmdb-key',
    ])
  })

  test('a film with no overview in either language has no synopsis', async () => {
    const fixture = useFixture()
    const net = fakeFetch((url) =>
      url.includes('/find/')
        ? json({ movie_results: [{ id: 9104, overview: '' }] })
        : json({ id: 9104, overview: '' }),
    )

    const synopsis = await fixture.ok(
      over(net.fetch)(
        Effect.flatMap(Effect.service(Tmdb), (tmdb) =>
          tmdb.synopsis('tt9000104'),
        ),
      ),
      KEYS,
    )

    expect(synopsis).toBeNull()
  })
})

// Recorded

// The on-demand sources over the recordings (`FILMES_GRAVACOES`), as the
// tests run them: hits, misses, the cache and its
// expiry, a missing key, and recorded failures with and without `vezes`.

const OMDB_WITHOUT_KEY =
  'OMDb sem chave de API (defina FILMES_OMDB_CHAVE); filmes sem classificação local saem da Sessão com criança'
const TMDB_OUT = (reason: string) =>
  `TMDB não respondeu (${reason}); o que o Wikidata não resolveu fica na fila; Procurar de novo, no fim dela, pergunta ao TMDB outra vez`

describe('OMDb', () => {
  test('gives the recorded Rated, dated the day it was fetched', async () => {
    const fixture = useFixture()

    const answer = await fixture.ok(
      withWarnings(ageRating('tt9000302')),
      RECORDED,
    )

    expect(answer).toEqual({
      value: { rated: 'PG', date: '2026-11-20', factId: 'omdb:tt9000302' },
      warnings: [],
    })
  })

  test('a film without a recording is not found, and that is cached too', async () => {
    const fixture = useFixture()

    const first = await fixture.ok(
      withWarnings(ageRating('tt9000303')),
      RECORDED,
    )
    // Neither key nor recordings: only the cache can answer, without a
    // warning.
    const again = await fixture.ok(
      withWarnings(ageRating('tt9000303')),
      OFFLINE,
    )

    expect(first).toEqual({ value: undefined, warnings: [] })
    expect(again).toEqual({ value: undefined, warnings: [] })
    expect(cacheRows(join(fixture.root, 'filmes-cache.sqlite'))).toEqual([
      {
        fonte: 'omdb',
        chave: 'tt9000303',
        corpo: { Response: 'False', Error: 'Movie not found!' },
        obtido_em: '2026-11-20',
        expira_em: '2026-12-20',
      },
    ])
  })
})

describe('OMDb', () => {
  test('"Not Rated" is a value; N/A and a blank one are not', async () => {
    const fixture = useFixture()
    const dir = recordingsCopy(fixture)
    writeFileSync(
      join(dir, 'omdb', 'tt8000001.json'),
      JSON.stringify({ Response: 'True', Rated: 'N/A' }),
    )
    writeFileSync(
      join(dir, 'omdb', 'tt8000002.json'),
      JSON.stringify({ Response: 'True', Rated: ' \u001c' }),
    )

    const ratings = await fixture.ok(
      Effect.all([
        ageRating('tt9000402'),
        ageRating('tt8000001'),
        ageRating('tt8000002'),
      ]),
      { ...RECORDED, FILMES_GRAVACOES: dir },
    )

    expect(ratings).toEqual([
      { rated: 'Not Rated', date: '2026-11-20', factId: 'omdb:tt9000402' },
      undefined,
      undefined,
    ])
  })

  test('without its key it warns once and asks nothing', async () => {
    const fixture = useFixture()

    const answer = await fixture.ok(
      withWarnings(
        Effect.all([ageRating('tt9000302'), ageRating('tt9000203')]),
      ),
      { ...RECORDED, FILMES_OMDB_CHAVE: undefined },
    )

    expect(answer).toEqual({
      value: [undefined, undefined],
      warnings: [OMDB_WITHOUT_KEY],
    })
    expect(cacheRows(join(fixture.root, 'filmes-cache.sqlite'))).toEqual([])
  })
})

describe('OMDb', () => {
  test('the cached answer lasts 30 days', async () => {
    const fixture = useFixture()
    await fixture.ok(ageRating('tt9000302'), RECORDED)

    const lastDay = await fixture.ok(withWarnings(ageRating('tt9000302')), {
      ...OFFLINE,
      FILMES_HOJE: '2026-12-19',
    })
    const expired = await fixture.ok(withWarnings(ageRating('tt9000302')), {
      ...OFFLINE,
      FILMES_HOJE: '2026-12-20',
    })

    expect(lastDay).toEqual({
      value: { rated: 'PG', date: '2026-11-20', factId: 'omdb:tt9000302' },
      warnings: [],
    })
    expect(expired).toEqual({
      value: undefined,
      warnings: [OMDB_WITHOUT_KEY],
    })
  })

  test('the cache is FILMES_CACHE when set, created with its folder', async () => {
    const fixture = useFixture()
    const cache = join(fixture.root, 'elsewhere', 'answers.sqlite')

    await fixture.ok(ageRating('tt9000302'), {
      ...RECORDED,
      FILMES_CACHE: cache,
    })

    expect(cacheRows(cache)).toHaveLength(1)
    expect(existsSync(join(fixture.root, 'filmes-cache.sqlite'))).toBe(false)
  })
})

describe('Does the Dog Die', () => {
  test('gives the votes per topic, by name, question or id', async () => {
    const fixture = useFixture()

    const topics = await fixture.ok(
      Effect.flatMap(Effect.service(DoesTheDogDie), (ddd) =>
        ddd.topics('tt9000105'),
      ),
      RECORDED,
    )

    const dogDies = { name: 'a dog dies', yes: 1, no: 14 }
    expect(topics && findTopic(topics, 'a dog dies')).toEqual(dogDies)
    expect(topics && findTopic(topics, '  Does the dog DIE ')).toEqual(dogDies)
    expect(topics && findTopic(topics, '153')).toEqual(dogDies)
    expect(topics && findTopic(topics, 'there are jump scares')).toEqual({
      name: 'there are jump scares',
      yes: 8,
      no: 1,
    })
    expect(topics && findTopic(topics, 'a cat dies')).toBeUndefined()
    expect(topics?.date).toBe('2026-11-20')
    expect(topics?.factId).toBe('ddd:tt9000105')
  })

  test('a film without topics has none', async () => {
    const fixture = useFixture()

    const topics = await fixture.ok(
      Effect.flatMap(Effect.service(DoesTheDogDie), (ddd) =>
        ddd.topics('tt9000106'),
      ),
      RECORDED,
    )

    expect(topics).toBeUndefined()
  })
})

const tmdb = Effect.service(Tmdb)

describe('TMDB', () => {
  test('searches films and series by title and year', async () => {
    const fixture = useFixture()

    const found = await fixture.ok(
      Effect.gen(function* () {
        const source = yield* tmdb
        return {
          films: yield* source.movies('Rio Abaixo', 2015),
          sameSlug: yield* source.movies('Rio Abaixo', 2014),
          series: yield* source.series('Gambito', 2020),
          none: yield* source.movies('Nenhum Filme', 2001),
        }
      }),
      RECORDED,
    )

    expect(found).toEqual({
      films: (
        recording('tmdb', 'filme-rio-abaixo-2015-cb01025b85e0') as {
          results: unknown[]
        }
      ).results,
      sameSlug: (
        recording('tmdb', 'filme-rio-abaixo-2014-cb01025b85e0') as {
          results: unknown[]
        }
      ).results,
      series: (
        recording('tmdb', 'serie-gambito-2020-cd32cf011871') as {
          results: unknown[]
        }
      ).results,
      none: [],
    })
  })
})

describe('TMDB', () => {
  test('gives the tconst and the runtime of a TMDB id', async () => {
    const fixture = useFixture()

    const found = await fixture.ok(
      Effect.gen(function* () {
        const source = yield* tmdb
        return {
          imdb: yield* source.imdbId(9101),
          imdbOfText: yield* source.imdbId('9101'),
          notAnId: yield* source.imdbId('abc'),
          unknown: yield* source.imdbId(9999),
          runtime: yield* source.runtime(9321),
          noRuntime: yield* source.runtime(9999),
          runtimeNotAnId: yield* source.runtime('9.5'),
        }
      }),
      RECORDED,
    )

    expect(found).toEqual({
      imdb: 'tt9000303',
      imdbOfText: 'tt9000303',
      notAnId: undefined,
      unknown: undefined,
      runtime: 6,
      noRuntime: undefined,
      runtimeNotAnId: undefined,
    })
  })
})

describe('TMDB', () => {
  test('the card has the pt-BR poster, title and overview, or nulls', async () => {
    const fixture = useFixture()

    const cards = await fixture.ok(
      Effect.gen(function* () {
        const source = yield* tmdb
        return [
          yield* source.card('tt9000104'),
          yield* source.card('tt9000999'),
          yield* source.card('9000104'),
        ]
      }),
      RECORDED,
    )

    const none = { poster: null, titlePt: null, overview: null }
    expect(cards).toEqual([
      {
        poster: 'https://image.tmdb.org/t/p/w185/hOrAsLeNtAs9104.jpg',
        titlePt: 'As Horas Lentas',
        overview:
          'Numa cidade do interior, uma relojoeira percebe que os relógios da casa atrasam um minuto por noite. Ela decide descobrir por quê, e o que acha muda a família inteira.',
      },
      none,
      none,
    ])
  })

  test('the extras give cast, BR certification, backdrop, BR titles, keywords, recommendations and collection', async () => {
    const fixture = useFixture()

    const extras = await fixture.ok(
      Effect.gen(function* () {
        const source = yield* tmdb
        return {
          full: yield* source.extras('tt9055801'),
          other: yield* source.extras('tt9055802'),
          empty: yield* source.extras('tt9000105'),
          notFound: yield* source.extras('tt9000999'),
        }
      }),
      RECORDED,
    )

    // Billing order by `order`, at most 10.
    expect(extras.full?.cast).toHaveLength(10)
    expect(extras.full?.cast.slice(0, 3)).toEqual([
      {
        tmdbId: 9055900,
        name: 'Zeca Prates',
        character: 'Tomé',
        photo: 'https://image.tmdb.org/t/p/w185/zEcAPrAtEs.jpg',
      },
      {
        tmdbId: 9055901,
        name: 'Rita Novaes',
        character: 'Dora',
        photo: null,
      },
      {
        tmdbId: 9055902,
        name: 'Ana Tôrres',
        character: 'Lia',
        photo: 'https://image.tmdb.org/t/p/w185/aNaToRrEs.jpg',
      },
    ])
    expect(extras.full).toMatchObject({
      tmdbId: 9055801,
      certificationBr: '16',
      // The best-voted backdrop with no language beats a better-voted one in English.
      backdrop: 'https://image.tmdb.org/t/p/w1280/fIcHaB.jpg',
      alternativeTitlesBr: ['Ficha Cheia', 'A Ficha'],
      keywords: [
        { id: 9056001, name: 'found family' },
        { id: 9056002, name: 'road trip' },
      ],
      // TMDB ids, in TMDB's order: the tconsts come later.
      recommendations: [9055802, 64002, 9101],
      collection: { id: 9055700, name: 'Fichas - Coleção' },
    })
    expect(extras.other).toEqual({
      tmdbId: 9055802,
      cast: [],
      // The theatrical one is empty: the digital one (4) before the TV's (5).
      certificationBr: '10',
      // No language-less backdrop: Portuguese before English.
      backdrop: 'https://image.tmdb.org/t/p/w1280/vAzIaPt.jpg',
      alternativeTitlesBr: [],
      keywords: [
        { id: 9056002, name: 'road trip' },
        { id: 9056003, name: 'small town' },
      ],
      recommendations: [9055801],
      collection: { id: 9055700, name: 'Fichas - Coleção' },
    })
    expect(extras.empty).toEqual({
      tmdbId: 9105,
      cast: [],
      certificationBr: null,
      backdrop: null,
      alternativeTitlesBr: [],
      keywords: [],
      recommendations: [],
      collection: null,
    })
    expect(extras.notFound).toBeNull()
  })

  test('the cached search is read without creating the cache', async () => {
    const fixture = useFixture()
    const cache = join(fixture.root, 'filmes-cache.sqlite')
    const cached = Effect.flatMap(tmdb, (source) =>
      source.cachedMovies('Rio Abaixo', 2015),
    )

    const before = await fixture.ok(cached, RECORDED)
    const created = existsSync(cache)
    await fixture.ok(
      Effect.flatMap(tmdb, (source) => source.movies('Rio Abaixo', 2015)),
      RECORDED,
    )
    const after = await fixture.ok(cached, OFFLINE)
    const otherYear = await fixture.ok(
      Effect.flatMap(tmdb, (source) => source.cachedMovies('Rio Abaixo', 2014)),
      OFFLINE,
    )

    expect(before).toBeUndefined()
    expect(created).toBe(false)
    expect(after).toEqual([
      expect.objectContaining({ id: 9101, title: 'Rio Abaixo' }),
    ])
    expect(otherYear).toBeUndefined()
  })
})

/** What TMDB answers around a search that fails and switches it off. */
const afterFailure = <A, E, R>(search: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const source = yield* tmdb
    return {
      off: yield* source.searchDisabled,
      failed: yield* search,
      offAfter: yield* source.searchDisabled,
      // Off: what has a recording is not asked...
      other: yield* source.movies('Porto Seguro', 2019),
      // ...but the cache still answers...
      cached: (yield* source.movies('Eco', 2021))?.length,
      // ...and the card is another profile, still on.
      card: (yield* source.card('tt9000104')).titlePt,
    }
  })

describe('recorded failures', () => {
  const RIO = 'filme-rio-abaixo-2015-cb01025b85e0'
  const search = Effect.flatMap(tmdb, (source) =>
    source.movies('Rio Abaixo', 2015),
  )

  test('fewer failures than tries are tried again, with no warning', async () => {
    const fixture = useFixture()
    const dir = recordingsCopy(fixture)
    recordFailure(dir, 'tmdb', RIO, {
      motivo: 'Connection reset by peer',
      vezes: 2,
    })

    const answer = await fixture.ok(withWarnings(search), {
      ...RECORDED,
      FILMES_GRAVACOES: dir,
    })

    expect(answer.value).toEqual([
      expect.objectContaining({ id: 9101, title: 'Rio Abaixo' }),
    ])
    expect(answer.warnings).toEqual([])
  })
})

describe('recorded failures', () => {
  const RIO = 'filme-rio-abaixo-2015-cb01025b85e0'
  const search = Effect.flatMap(tmdb, (source) =>
    source.movies('Rio Abaixo', 2015),
  )

  test.each([
    ['three times', { motivo: 'Connection reset by peer', vezes: 3 }],
    ['always', { motivo: 'Connection reset by peer' }],
  ])(
    'a failure %s switches the source off for the request, uncached',
    async (_, failure) => {
      const fixture = useFixture()
      const dir = recordingsCopy(fixture)
      recordFailure(dir, 'tmdb', RIO, failure)
      const vars = { ...RECORDED, FILMES_GRAVACOES: dir }
      await fixture.ok(
        Effect.flatMap(tmdb, (source) => source.movies('Eco', 2021)),
        vars,
      )

      const answer = await fixture.ok(withWarnings(afterFailure(search)), vars)

      expect(answer).toEqual({
        value: {
          off: false,
          failed: undefined,
          offAfter: true,
          other: undefined,
          cached: 2,
          card: 'As Horas Lentas',
        },
        warnings: [TMDB_OUT('Connection reset by peer')],
      })
      const keys = cacheRows(join(fixture.root, 'filmes-cache.sqlite')).map(
        (row) => row['chave'],
      )
      expect(keys).toEqual([
        'filme-eco-2021-330a4e5fcb85',
        'find-tt9000104-pt-BR',
      ])
    },
  )
})

describe('recorded failures', () => {
  const RIO = 'filme-rio-abaixo-2015-cb01025b85e0'
  const search = Effect.flatMap(tmdb, (source) =>
    source.movies('Rio Abaixo', 2015),
  )

  test('the next request on the engine starts with the source on and the count at zero', async () => {
    const fixture = useFixture()
    const dir = recordingsCopy(fixture)
    recordFailure(dir, 'tmdb', RIO, { motivo: 'timed out', vezes: 3 })
    const engine = makeEngine({
      ...fixture.vars,
      ...RECORDED,
      FILMES_GRAVACOES: dir,
    })

    try {
      const first = await engine.run(withWarnings(search))
      const second = await engine.run(withWarnings(search))

      const expected = {
        exitCode: 0,
        output: { value: undefined, warnings: [TMDB_OUT('timed out')] },
      }
      expect(first).toEqual(expected)
      expect(second).toEqual(expected)
    } finally {
      await engine.dispose()
    }
  })
})

describe('recorded failures', () => {
  const RIO = 'filme-rio-abaixo-2015-cb01025b85e0'
  const search = Effect.flatMap(tmdb, (source) =>
    source.movies('Rio Abaixo', 2015),
  )

  test('the failure count is per key and per profile', async () => {
    const fixture = useFixture()
    const dir = recordingsCopy(fixture)
    recordFailure(dir, 'tmdb', 'find-tt9000104-pt-BR', {
      motivo: 'x',
      vezes: 2,
    })
    recordFailure(dir, 'tmdb', 'externos-9101', { motivo: 'x', vezes: 2 })

    const answer = await fixture.ok(
      withWarnings(
        Effect.gen(function* () {
          const source = yield* tmdb
          return [
            (yield* source.card('tt9000104')).titlePt,
            yield* source.imdbId(9101),
          ]
        }),
      ),
      { ...RECORDED, FILMES_GRAVACOES: dir },
    )

    expect(answer).toEqual({
      value: ['As Horas Lentas', 'tt9000303'],
      warnings: [],
    })
  })

  test('a broken failure recording is an internal error', async () => {
    const fixture = useFixture()
    const dir = recordingsCopy(fixture)
    writeFileSync(join(dir, 'tmdb', `${RIO}.falha.json`), '{"vezes": "duas"}')

    const outcome = await fixture.run(search, {
      ...RECORDED,
      FILMES_GRAVACOES: dir,
    })

    expect(outcome.exitCode).toBe(1)
    expect(outcome.output).toMatchObject({ error: { code: 'internal' } })
  })
})

test('the run keeps the warnings in the order the sources gave them', async () => {
  const fixture = useFixture()
  rmSync(join(fixture.root, 'filmes-cache.sqlite'), { force: true })

  const warnings = await fixture.ok(
    Effect.gen(function* () {
      yield* ageRating('tt9000302')
      yield* Effect.flatMap(Effect.service(DoesTheDogDie), (ddd) =>
        ddd.topics('tt9000105'),
      )
      return yield* (yield* Run).warnings
    }),
    { ...OFFLINE, FILMES_GRAVACOES: undefined },
  )

  expect(warnings).toEqual([
    OMDB_WITHOUT_KEY,
    'Does the Dog Die sem chave de API (defina FILMES_DDD_CHAVE); o gatilho fica sem informação e nenhum filme sai por ele',
  ])
})

// TMDB for a show (#510): the recordings answer the /find with
// `tv_results` and the /tv/<id> endpoints; a request to /movie/<id> for a
// show finds a failing recording and the source warns.
//   Vila Serena (9501): pt-BR poster and overview, a pt-BR trailer, rated
//     16 in BR (TV-14 in the US).
//   O Vale Calado (9502): no pt-BR overview (the English one from
//     /tv/9502), TV-PG in the US, 15 in GB.
//   Estação Norte (9503): a poster, no overview in the /find (the card
//     has none), a pt-BR one from /tv/9503 for the Cartaz (#934), rated
//     only in DE.
const SHOWS_TMDB = {
  FILMES_TMDB_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: RECORDINGS,
} as const

// TMDB for a Série de TV (#510):
test('the card of a show: poster and synopsis from the tv lookup, the year range and the seasons', async () => {
  const card = await useFixture().ok(
    filmCard({ film: 'tt9050701' }),
    SHOWS_TMDB,
  )

  expect(card).toMatchObject({
    title: 'Vila Serena',
    originalTitle: null,
    kind: 'show',
    year: 2019,
    endYear: 2022,
    seasons: 3,
    poster: 'https://image.tmdb.org/t/p/w185/vIlAsErEnA9501.jpg',
    synopsis: expect.stringContaining('vila de pescadores'),
  })
  expect(card.attributions).toHaveLength(1)
})

test('a film’s card says it is a film, with no seasons', async () => {
  const card = await useFixture().ok(filmCard({ film: 'tt9000601' }))

  expect(card).toMatchObject({ kind: 'film', endYear: null, seasons: null })
})

test('the public card carries the kind, the year range and the seasons', async () => {
  const [show, film] = await useFixture().ok(
    filmCards(['tt9050703', 'tt9000102']),
    SHOWS_TMDB,
  )

  expect(show).toMatchObject({
    kind: 'show',
    year: 2015,
    endYear: null,
    seasons: 2,
    poster: 'https://image.tmdb.org/t/p/w342/eStAcAoNoRtE9503.jpg',
    synopsis: null,
  })
  expect(film).toMatchObject({ kind: 'film', seasons: null })
})

const showBillboard = suiteFixture(async (fixture) => {
  const opened = await fixture.ok(
    recommendSession({ attendees: ['dono'], count: 3, kind: 'show' }),
  )

  return fixture.ok(billboard({ session: opened.session.id }), SHOWS_TMDB)
})

test('the Cartaz of a show: the tv trailer and the English synopsis, no /movie/ request', () => {
  const out = showBillboard()

  const byId = new Map(out.billboard.films.map((f) => [f.id, f]))
  expect(byId.get('tt9050701')).toMatchObject({
    trailer: 'https://www.youtube.com/watch?v=vIlAsErEnA1',
    synopsis: expect.stringContaining('vila de pescadores'),
  })
  expect(byId.get('tt9050702')).toMatchObject({
    synopsis: expect.stringContaining('A detective returns'),
    synopsisLanguage: 'en',
  })
  expect(byId.get('tt9050702')).not.toHaveProperty('trailer')
  expect(out.warnings).toEqual([])
})

test('a show whose /find has no pt-BR overview takes the one /tv gives in pt-BR (#934)', () => {
  const out = showBillboard()

  const show = out.billboard.films.find((f) => f.id === 'tt9050703')
  expect(show?.synopsis).toContain('fim da linha')
  expect(show).not.toHaveProperty('synopsisLanguage')
})

// the child Restrição on a show (#510):
test('reads the TMDB content rating, BR first, then US; with neither, the show is out', async () => {
  const out = await engineRecommendation(
    useFixture(),
    { attendees: ['dono'], count: 10, kind: 'show', child: 10 },
    SHOWS_TMDB,
  )

  // Vila Serena is 16 in BR (its TV-14 does not count); Estação Norte
  // has only a German rating.
  expect(titles(out)).toEqual(['O Vale Calado'])
  expect(
    film(out, 'O Vale Calado')
      .filmLines.filter((e) => e.text.startsWith('classificação'))
      .map((e) => [e.text, e.source]),
  ).toEqual([
    ['classificação 10 (TV Parental Guidelines TV-PG convertida)', 'TMDB'],
  ])
})

test('childAge 16 lets the show rated 16 in BR in', async () => {
  const out = await engineRecommendation(
    useFixture(),
    { attendees: ['dono'], count: 10, kind: 'show', child: 16 },
    SHOWS_TMDB,
  )

  expect(titles(out).toSorted()).toEqual(['O Vale Calado', 'Vila Serena'])
  expect(
    film(out, 'Vila Serena').filmLines.find((e) =>
      e.text.startsWith('classificação'),
    )?.text,
  ).toBe('classificação 16 (ClassInd)')
})
