import { Effect } from 'effect'
import { describe, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  Fetch,
  makeEngine,
  personRate,
  prepareSession,
  recommendSession,
  Sqlite,
  type EngineServices,
  type Outcome,
  type RecommendSessionRequest,
  type Run,
  type RunOptions,
  type SessionRecommendation,
  type TraktConnection,
  type Vars,
} from '../../src/index.ts'
import { signUp } from '../data/accounts.ts'
import { useFixture, type Fixture } from '../fixture.ts'

// The Recomendação O que assistir? prepares (#1583, #4542) and the open that
// takes it. OMDb is a `fetch` of the test's, so a computation stops where the
// test holds its answer: no test waits on a clock.

const REQUEST: RecommendSessionRequest = { attendees: ['dono', 'iara'] }
/** Another request, which asks a source that `REQUEST` does not. */
const OTHER: RecommendSessionRequest = {
  attendees: ['dono', 'iara'],
  triggers: ['a dog dies'],
}
const BRUNO = { owner: 'bruno' }

const NOT_FOUND = { Response: 'False', Error: 'Movie not found!' }

/** An OMDb that answers nothing until `release`; `asked` is its first
 * question, when the computation is under way. */
const heldSource = (body: object = NOT_FOUND) => {
  const asked = Promise.withResolvers<void>()
  const held = Promise.withResolvers<void>()
  let questions = 0
  const fetch: typeof globalThis.fetch = async () => {
    questions += 1
    asked.resolve()
    await held.promise
    return Response.json(body)
  }
  return {
    fetch,
    asked: asked.promise,
    release: held.resolve,
    questions: () => questions,
  }
}

const answering: typeof globalThis.fetch = async () => Response.json(NOT_FOUND)

/** One engine for the whole test, as the app keeps one. */
const engineOf = (
  fixture: Fixture,
  { vars, trakt }: { vars?: Vars; trakt?: TraktConnection } = {},
) => {
  const engine = makeEngine(
    {
      ...fixture.vars,
      FILMES_OMDB_CHAVE: 'key',
      FILMES_DDD_CHAVE: 'key',
      ...vars,
    },
    trakt && { trakt },
  )
  onTestFinished(() => engine.dispose())
  const run = <A, E>(
    effect: Effect.Effect<A, E, EngineServices | Run>,
    options: RunOptions = BRUNO,
    fetch = answering,
  ) => engine.run(Effect.provideService(effect, Fetch, fetch), options)
  return {
    run,
    prepare: (
      request = REQUEST,
      options?: RunOptions,
      fetch?: typeof globalThis.fetch,
    ) => run(prepareSession(request), options, fetch),
    open: (
      request = REQUEST,
      options?: RunOptions,
      fetch?: typeof globalThis.fetch,
    ) => run(recommendSession(request), options, fetch),
    version: () =>
      run(Effect.flatMap(Sqlite, (db) => db.versionFor({ all: true }))),
  }
}

const valueOf = <A>(outcome: Outcome<A>): A => {
  if (outcome.exitCode !== 0)
    throw new Error(`expected success, got ${JSON.stringify(outcome)}`)
  return outcome.output
}

const codeOf = (outcome: Outcome<unknown>) =>
  outcome.exitCode === 0 ? 'ok' : outcome.output.error.code

/** What an open gives with nothing prepared, on another copy (`fixture`). */
const unprepared = async (
  fixture: Fixture,
  request = REQUEST,
  options: RunOptions = BRUNO,
): Promise<SessionRecommendation> =>
  valueOf(await engineOf(fixture).open(request, options))

describe('the open after a preparation', () => {
  test('takes the prepared list: films, order, Aposta, Evidência and warnings', async () => {
    // Without its key, OMDb gives the list a warning.
    const vars = { FILMES_OMDB_CHAVE: undefined }
    const plain = valueOf(await engineOf(useFixture(), { vars }).open())
    const engine = engineOf(useFixture(), { vars })

    valueOf(await engine.prepare())

    expect(plain.warnings).not.toEqual([])
    expect(valueOf(await engine.open())).toEqual(plain)
  })

  test('waits for the same computation when it still runs', async () => {
    const engine = engineOf(useFixture())
    const source = heldSource()
    const opening = heldSource()

    const preparing = engine.prepare(REQUEST, BRUNO, source.fetch)
    await source.asked
    const opened = engine.open(REQUEST, BRUNO, opening.fetch)
    source.release()

    valueOf(await preparing)
    expect(valueOf(await opened)).toEqual(await unprepared(useFixture()))
    expect(opening.questions()).toBe(0)
  })

  test('computes its own list when the page that prepared it went away', async () => {
    const engine = engineOf(useFixture())
    const source = heldSource()
    const page = new AbortController()

    const preparing = engine.prepare(
      REQUEST,
      { ...BRUNO, signal: page.signal },
      source.fetch,
    )
    await source.asked
    const opened = [engine.open(), engine.open()]
    page.abort()

    expect(codeOf(await preparing)).toBe('internal')
    const [first, second] = (await Promise.all(opened)).map(valueOf)
    const { films } = await unprepared(useFixture())
    expect(first?.films).toEqual(films)
    expect(second?.films).toEqual(films)
  })

  test('computes its own list when the preparation failed', async () => {
    const engine = engineOf(useFixture())
    const refused = { ...REQUEST, similar: ['tt0000001'] }

    expect(codeOf(await engine.prepare(refused))).toBe('invalid_usage')

    expect(codeOf(await engine.open(refused))).toBe('invalid_usage')
    expect(valueOf(await engine.open())).toEqual(await unprepared(useFixture()))
  })

  test('asks again the source that did not answer the preparation', async () => {
    const engine = engineOf(useFixture())
    const silent = heldSource({ Response: 'False', Error: 'Invalid API key!' })
    const answered = heldSource()
    silent.release()
    answered.release()

    valueOf(await engine.prepare(REQUEST, BRUNO, silent.fetch))

    expect(valueOf(await engine.open(REQUEST, BRUNO, answered.fetch))).toEqual(
      await unprepared(useFixture()),
    )
    expect(answered.questions()).toBeGreaterThan(0)
  })

  test('has the Nota given since', async () => {
    const rate = (engine: ReturnType<typeof engineOf>) =>
      engine.run(
        personRate({
          person: 'bruno',
          ratings: [{ film: 'tt9001101', rating: 2 }],
        }),
      )
    const engine = engineOf(useFixture())
    valueOf(await engine.prepare())
    valueOf(await rate(engine))

    const opened = valueOf(await engine.open())

    const plain = engineOf(useFixture())
    valueOf(await rate(plain))
    expect(opened).toEqual(valueOf(await plain.open()))
    expect(opened.films).not.toEqual((await unprepared(useFixture())).films)
  })

  test('is of the day it opens', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-11-20T15:00Z') })
    onTestFinished(() => void vi.useRealTimers())
    const engine = engineOf(useFixture(), { vars: { FILMES_HOJE: undefined } })
    valueOf(await engine.prepare())
    vi.setSystemTime(Date.parse('2026-11-21T15:00Z'))

    const opened = valueOf(await engine.open())

    const vars = { FILMES_HOJE: '2026-11-21' }
    expect(opened).toEqual(
      valueOf(await engineOf(useFixture(), { vars }).open()),
    )
    expect(opened.session.id).toMatch(/^2026-11-21/)
  })

  test('answers the request as it is now', async () => {
    const engine = engineOf(useFixture())
    valueOf(await engine.prepare())

    expect(valueOf(await engine.open(OTHER))).toEqual(
      await unprepared(useFixture(), OTHER),
    )
  })
})

describe('a preparation', () => {
  test('writes no Session, reads no Trakt and leaves the data version', async () => {
    const fixture = useFixture()
    const accessToken = vi.fn<TraktConnection['accessToken']>(async () => null)
    const engine = engineOf(fixture, {
      trakt: { clientId: 'fixture', accessToken },
    })
    const changes = fixture.trackChanges()
    const version = valueOf(await engine.version())

    valueOf(await engine.prepare())

    expect(changes()).toEqual([])
    expect(fixture.docs.list('sessions')).toEqual([])
    expect(accessToken).not.toHaveBeenCalled()
    expect(valueOf(await engine.version())).toEqual(version)
  })

  test('is never another Dono’s, and never holds her open', async () => {
    const fixture = useFixture()
    const engine = engineOf(fixture)
    const source = heldSource()
    const VERA = { owner: 'vera' }

    const brunos = engine.prepare(REQUEST, BRUNO, source.fetch)
    await source.asked
    // "dono" is each one's own: the same words, another list.
    const veras = valueOf(await engine.open(REQUEST, VERA))
    source.release()
    valueOf(await brunos)

    expect(veras.attendees).toEqual(['vera', 'iara'])
    expect(veras).toEqual(await unprepared(useFixture(), REQUEST, VERA))
  })

  test('is never another Conta’s', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const rui = await signUp(fixture, 'rui', 'Rui')
    const engine = engineOf(fixture)
    const source = heldSource()
    const alone = { attendees: ['dono'] }

    const anas = engine.prepare(alone, ana.as, source.fetch)
    await source.asked
    const ruis = valueOf(await engine.open(alone, rui.as))
    source.release()
    valueOf(await anas)

    expect(ruis.attendees).toEqual([rui.person])
    expect(valueOf(await engine.open(alone, ana.as)).attendees).toEqual([
      ana.person,
    ])
  })
})

describe('the preparations at once', () => {
  test('one runs: another is refused, and an open is not', async () => {
    const engine = engineOf(useFixture())
    const source = heldSource()

    const running = engine.prepare(REQUEST, BRUNO, source.fetch)
    await source.asked

    expect(codeOf(await engine.prepare(OTHER))).toBe('rate_limited')
    expect(valueOf(await engine.open(OTHER))).toEqual(
      await unprepared(useFixture(), OTHER),
    )
    source.release()
    valueOf(await running)
  })

  test('the same request joins the one running, and takes no place after it', async () => {
    const engine = engineOf(useFixture())
    const source = heldSource()

    const first = engine.prepare(REQUEST, BRUNO, source.fetch)
    await source.asked
    const second = engine.prepare()
    source.release()
    expect([await first, await second].map(codeOf)).toEqual(['ok', 'ok'])

    const other = heldSource()
    const running = engine.prepare(OTHER, BRUNO, other.fetch)
    await other.asked
    expect(codeOf(await engine.prepare())).toBe('ok')
    other.release()
    valueOf(await running)
  })

  test('it leaves its place when it fails and when its page goes away', async () => {
    const engine = engineOf(useFixture())
    const page = new AbortController()
    const source = heldSource()

    const failing = { ...REQUEST, similar: ['tt0000001'] }
    expect(codeOf(await engine.prepare(failing))).toBe('invalid_usage')
    const running = engine.prepare(
      REQUEST,
      { ...BRUNO, signal: page.signal },
      source.fetch,
    )
    await source.asked
    page.abort()
    await running

    expect(codeOf(await engine.prepare(OTHER))).toBe('ok')
  })
})
