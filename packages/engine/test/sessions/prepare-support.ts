import { Effect } from 'effect'
import { onTestFinished } from 'vite-plus/test'
import {
  Fetch,
  makeEngine,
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
import { type Fixture } from '../fixture.ts'

// What the tests of a prepared Recomendação share: the requests, an engine that lives for the test, and a source that
// answers when the test says.

export const REQUEST: RecommendSessionRequest = { attendees: ['dono', 'iara'] }
/** Another request, which asks a source that `REQUEST` does not. */
export const OTHER: RecommendSessionRequest = {
  attendees: ['dono', 'iara'],
  triggers: ['a dog dies'],
}
export const BRUNO = { owner: 'bruno' }

export const NOT_FOUND = { Response: 'False', Error: 'Movie not found!' }

/** An OMDb that answers nothing until `release`; `asked` is its first
 * question, when the computation is under way. */
export const heldSource = (body: object = NOT_FOUND) => {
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
export const engineOf = (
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

export const valueOf = <A>(outcome: Outcome<A>): A => {
  if (outcome.exitCode !== 0)
    throw new Error(`expected success, got ${JSON.stringify(outcome)}`)
  return outcome.output
}

export const codeOf = (outcome: Outcome<unknown>) =>
  outcome.exitCode === 0 ? 'ok' : outcome.output.error.code

/** What an open gives with nothing prepared, on another copy (`fixture`). */
export const unprepared = async (
  fixture: Fixture,
  request = REQUEST,
  options: RunOptions = BRUNO,
): Promise<SessionRecommendation> =>
  valueOf(await engineOf(fixture).open(request, options))
