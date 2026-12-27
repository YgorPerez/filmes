import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Clock, Duration, Effect, References } from 'effect'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  childBirthYearSet,
  Fetch,
  filmNews,
  filmNewsOffered,
  makeEngine,
  requestToday,
} from '../../src/index.ts'
import { signUp } from '../data/accounts.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { RECORDED, recordFailure, recordingsCopy } from './support.ts'

// Notícias (#3850): the Guardian's headlines about a film. The recorded articles are invented: its terms let nobody
// keep a real one for more than a day.

/** By Rui Tavares, of 2008, in a series with Fronteira II and Mar Aberto. */
const FRONTEIRA = 'tt9000401'
/** Another of his, which the Guardian has nothing on. */
const A_VOLTA_DO_MAR = 'tt9000403'
const O_FAROL = 'tt9000101'
const SERIES = 'tt9050701'

const visitor = (film: string) => ({ film, viewer: null })

const HOUR = 3_600_000
const START = Date.parse('2026-11-20T12:00:00Z')

/** A clock that moves only by the turns and the pauses waited on it: a
 * deadline, 8 seconds or more, never comes. */
const clockAt = (start: number) => {
  let now = start
  const clock: Clock.Clock = {
    currentTimeMillisUnsafe: () => now,
    currentTimeMillis: Effect.sync(() => now),
    currentTimeNanosUnsafe: () => BigInt(now) * 1_000_000n,
    currentTimeNanos: Effect.sync(() => BigInt(now) * 1_000_000n),
    monotonicTimeNanosUnsafe: () => BigInt(now) * 1_000_000n,
    monotonicTimeNanos: Effect.sync(() => BigInt(now) * 1_000_000n),
    sleep: (duration) => {
      const ms = Duration.toMillis(duration)
      if (ms >= 8000) return Effect.never
      return Effect.sync(() => {
        now += ms
      })
    },
  }
  return {
    clock,
    now: () => now,
    pass: (ms: number) => {
      now += ms
    },
  }
}

test('the page gets the headlines about the film: not its sequels, its series, the play before it nor a passing mention', async () => {
  const fixture = useFixture()
  expect(await fixture.ok(filmNews(visitor(FRONTEIRA)), RECORDED)).toEqual([
    {
      headline: '‘We shot it in nine days’: Rui Tavares on Fronteira',
      byline: 'Ada Vale and Ben Ode',
      date: '2009-02-11',
      url: 'https://www.theguardian.com/film/2009/invented-2',
      // Its picture was not at the Guardian's own address.
      photo: null,
    },
    {
      headline: 'Fronteira review – a border town holds its breath',
      byline: 'Ada Vale',
      date: '2008-10-03',
      url: 'https://www.theguardian.com/film/2008/invented-1',
      photo: 'https://media.guim.co.uk/invented-1/0_0_2560_1536/500.jpg',
    },
    {
      headline: 'Venice: Fronteira wins the jury over',
      byline: null,
      date: '2008-09-01',
      url: 'https://www.theguardian.com/film/2008/invented-3',
      photo: null,
    },
  ])
})

test('the section is offered without asking the Guardian, and no more once it has nothing', async () => {
  const fixture = useFixture()
  const offered = (film: string, vars = {}) =>
    fixture.ok(filmNewsOffered(visitor(film)), { ...RECORDED, ...vars })
  expect(await offered(A_VOLTA_DO_MAR)).toBe(true)
  expect(await fixture.ok(filmNews(visitor(A_VOLTA_DO_MAR)), RECORDED)).toEqual(
    [],
  )
  expect(await offered(A_VOLTA_DO_MAR)).toBe(false)
  expect(await offered(FRONTEIRA)).toBe(true)
  await fixture.ok(filmNews(visitor(FRONTEIRA)), RECORDED)
  expect(await offered(FRONTEIRA)).toBe(true)
  // A Série de TV, a title out of the Catálogo, and no key.
  expect(await offered(SERIES)).toBe(false)
  expect(await offered('tt0000000')).toBe(false)
  const noKey = { FILMES_GUARDIAN_CHAVE: undefined }
  expect(await offered(FRONTEIRA, noKey)).toBe(false)
  expect(
    await fixture.ok(filmNews(visitor(FRONTEIRA)), { ...RECORDED, ...noKey }),
  ).toEqual([])
})

test('a child gets none of it', async () => {
  const fixture = useFixture()
  await fixture.ok(
    childBirthYearSet({ person: 'teo', birthYear: 2013 }),
    {},
    { owner: 'bruno', account: await accountOf(fixture) },
  )
  for (const film of [O_FAROL, FRONTEIRA]) {
    const request = { film, viewer: 'teo' }
    expect(await fixture.ok(filmNewsOffered(request), RECORDED)).toBe(false)
    expect(await fixture.ok(filmNews(request), RECORDED)).toEqual([])
  }
  expect(
    await fixture.ok(
      filmNewsOffered({ film: O_FAROL, viewer: 'bruno' }),
      RECORDED,
    ),
  ).toBe(true)
})

const accountOf = async (fixture: Fixture) => {
  const bruno = await signUp(fixture, 'bruno', 'Bruno')
  return bruno.account
}

test('a source that fails gives none, and is asked again the next time', async () => {
  const fixture = useFixture()
  const dir = recordingsCopy(fixture)
  recordFailure(dir, 'guardian', FRONTEIRA, { motivo: 'HTTP 429', vezes: 3 })
  const vars = { ...RECORDED, FILMES_GRAVACOES: dir }
  const twice = Effect.all([
    filmNews(visitor(FRONTEIRA)),
    filmNewsOffered(visitor(FRONTEIRA)),
    filmNews(visitor(FRONTEIRA)),
  ])
  const [failed, offered, again] = await fixture.ok(twice, vars)
  expect(failed).toEqual([])
  expect(offered).toBe(true)
  expect(again).toHaveLength(3)
})

const ANSWER = readFileSync(
  join(RECORDED.FILMES_GRAVACOES, 'guardian', `${FRONTEIRA}.json`),
  'utf8',
)

/** The network instead of the recordings, on a clock of its own. */
const LIVE = { ...RECORDED, FILMES_GRAVACOES: undefined }

const network = (fixture: Fixture, start = START) => {
  const time = clockAt(start)
  const asked: { at: number; url: string; key: string | null }[] = []
  const answer: typeof fetch = async (input, init) => {
    asked.push({
      at: time.now(),
      url: input instanceof Request ? input.url : input.toString(),
      key: new Headers(init?.headers).get('api-key'),
    })
    return new Response(ANSWER)
  }
  const news = (film: string) =>
    fixture.ok(
      filmNews(visitor(film)).pipe(
        Effect.provideService(Fetch, answer),
        Effect.provideService(Clock.Clock, time.clock),
      ),
      LIVE,
    )
  return { asked, news, time }
}

test('the search asks for the title and the director, and the key goes in no address', async () => {
  const { asked, news } = network(useFixture())
  await news(FRONTEIRA)
  const { searchParams } = new URL(asked[0]!.url)
  expect(searchParams.get('section')).toBe('film')
  expect(searchParams.get('q')).toBe(
    '("Fronteira") AND ("Rui Tavares" OR "Tavares Rui")',
  )
  expect(searchParams.get('from-date')).toBe('2007-06-01')
  expect(searchParams.get('show-fields')).toContain('thumbnail')
  expect(asked[0]!.key).toBe('chave-de-teste')
  expect(asked[0]!.url).not.toContain('chave-de-teste')
})

test('two films opened together are asked a second apart, and each once', async () => {
  const { asked, news } = network(useFixture())
  await news(FRONTEIRA)
  await news(O_FAROL)
  await news(FRONTEIRA)
  expect(asked).toHaveLength(2)
  expect(asked[1]!.at - asked[0]!.at).toBeGreaterThan(1000)
})

test('after 500 requests in a day the section is empty, until the day passes', async () => {
  const fixture = useFixture()
  const { asked, news, time } = network(fixture)
  const refused = await fixture.ok(
    Effect.gen(function* () {
      // An answer that cannot be read is not kept, so each opening asks.
      for (let i = 0; i < 500; i++) yield* filmNews(visitor(FRONTEIRA))
      return yield* filmNews(visitor(FRONTEIRA))
    }).pipe(
      Effect.provideService(Fetch, async () => {
        asked.push({ at: time.now(), url: '', key: null })
        return new Response('{')
      }),
      // 500 lines of the same failure.
      Effect.provideService(References.MinimumLogLevel, 'None'),
      Effect.provideService(Clock.Clock, time.clock),
    ),
    LIVE,
  )
  expect(refused).toEqual([])
  expect(asked).toHaveLength(500)
  expect(await news(FRONTEIRA)).toEqual([])
  expect(asked).toHaveLength(500)
  time.pass(24 * HOUR)
  expect(await news(FRONTEIRA)).toHaveLength(3)
})

/** Whether the files beside the database hold `text`, as bytes on the disk. */
const onDisk = (fixture: Fixture, text: string) =>
  readdirSync(fixture.root)
    .filter((name) => name.includes('-cache.sqlite'))
    .some((name) => readFileSync(join(fixture.root, name)).includes(text))

test('nothing of the Guardian is kept for a day: asked again, or deleted with no one asking', async () => {
  const fixture = useFixture()
  const { asked, news, time } = network(fixture, Date.now() - 23 * HOUR)
  await news(FRONTEIRA)
  expect(onDisk(fixture, 'invented-1')).toBe(true)
  // Only the headline, the byline, the day, the link and the photo's address
  // are ever kept.
  expect(onDisk(fixture, 'thriller waits')).toBe(false)
  expect(onDisk(fixture, 'chave-de-teste')).toBe(false)
  time.pass(21 * HOUR)
  await news(FRONTEIRA)
  expect(asked).toHaveLength(1)
  time.pass(2 * HOUR)
  await news(FRONTEIRA)
  expect(asked).toHaveLength(2)
})

test('the process deletes what expired as it starts', async () => {
  const fixture = useFixture()
  const { news } = network(fixture, Date.now() - 23 * HOUR)
  await news(FRONTEIRA)
  expect(onDisk(fixture, 'invented-1')).toBe(true)
  const engine = makeEngine({ ...fixture.vars, ...LIVE })
  onTestFinished(() => engine.dispose())
  // Its first call starts it, whatever it asks.
  await engine.run(requestToday)
  await vi.waitFor(() => expect(onDisk(fixture, 'invented-1')).toBe(false))
})
