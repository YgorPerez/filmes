import { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  recommend,
  recommendSession,
  Sqlite,
  type RecommendSessionRequest,
  type RunOptions,
} from '../../src/index.ts'
import { type Fixture, useFixture } from '../fixture.ts'
import {
  BRUNO,
  codeOf,
  engineOf,
  heldSource,
  OTHER,
  REQUEST,
  unprepared,
  valueOf,
} from './prepare-support.ts'

// Who goes first when a preparation meets the open of another request (#4540). An open is held in the middle of its own
// work by a read of the database the test answers, and a preparation tells that it went on by asking its source, which
// comes after the signals.

const opensOf = (engine: ReturnType<typeof engineOf>) => {
  /** An open that computes until `release`, with its data at hand. */
  const busy = async (
    request: RecommendSessionRequest = { attendees: ['teo'] },
    options: RunOptions = BRUNO,
  ) => {
    const reading = Promise.withResolvers<void>()
    const held = Promise.withResolvers<void>()
    const hold = Effect.promise(() => {
      reading.resolve()
      return held.promise
    })
    const opened = engine.run(
      Effect.flatMap(Sqlite, (sqlite) =>
        Effect.provideService(recommendSession(request), Sqlite, {
          ...sqlite,
          read: (use, reads) =>
            sqlite.read(
              (db) =>
                use({
                  ...db,
                  all: (sql, ...params) =>
                    sql.includes('arestas')
                      ? Effect.andThen(hold, db.all(sql, ...params))
                      : db.all(sql, ...params),
                }),
              reads,
            ),
        }),
      ),
      options,
    )
    await reading.promise
    return { opened, release: held.resolve }
  }
  let asked = 0
  /** Another open, of a request nobody made, from its start to its end. */
  const whole = async () =>
    valueOf(
      await engine.open({ attendees: ['iara'], request: `open ${++asked}` }),
    )
  /** Rankings that write nothing, one after the other: long enough for a
   * preparation that goes on to ask its source. */
  const rankings = async () => {
    const asked = { attendees: ['bruno', 'iara', 'teo', 'rosa'] }
    valueOf(await engine.run(recommend(asked)))
    valueOf(await engine.run(recommend(asked)))
  }
  return { busy, whole, rankings }
}

/** A preparation of `REQUEST` that began beside an open still computing. */
const besideAnOpen = async (fixture: Fixture, options: RunOptions = BRUNO) => {
  const engine = engineOf(fixture)
  const opens = opensOf(engine)
  const open = await opens.busy()
  const source = heldSource()
  source.release()
  const preparing = engine.prepare(REQUEST, options, source.fetch)
  return { engine, ...opens, open, source, preparing }
}

test('a preparation beside another request’s open lets it go first, and goes on after it', async () => {
  const { rankings, open, source, preparing } = await besideAnOpen(useFixture())

  await rankings()

  expect(source.questions()).toBe(0)
  open.release()
  valueOf(await open.opened)
  expect(codeOf(await preparing)).toBe('ok')
  expect(source.questions()).toBeGreaterThan(0)
})

test('a preparation beside another request’s open goes on as soon as an open waits for it', async () => {
  const { engine, rankings, open, source, preparing } =
    await besideAnOpen(useFixture())
  await rankings()
  expect(source.questions()).toBe(0)

  const lists: string[] = []
  const opened = await engine.open(REQUEST, {
    ...BRUNO,
    onOpening: ({ list }) => void lists.push(list),
  })

  // The other one still computes.
  valueOf(await preparing)
  expect(lists).toEqual(['waited'])
  open.release()
  valueOf(await open.opened)
  expect(valueOf(opened).films).toEqual((await unprepared(useFixture())).films)
})

test('a preparation beside another request’s open goes on as soon as the same request is prepared again', async () => {
  const { engine, rankings, open, preparing } = await besideAnOpen(useFixture())
  await rankings()

  expect(codeOf(await engine.prepare())).toBe('ok')

  valueOf(await preparing)
  open.release()
  valueOf(await open.opened)
})

test('a preparation beside another request’s open goes on while the open only waits for a source', async () => {
  const engine = engineOf(useFixture())
  const source = heldSource()
  const opened = engine.open(OTHER, BRUNO, source.fetch)
  await source.asked

  expect(codeOf(await engine.prepare())).toBe('ok')

  source.release()
  valueOf(await opened)
})

test('a preparation beside another request’s open goes on when the open is given up', async () => {
  const engine = engineOf(useFixture())
  const page = new AbortController()
  const open = await opensOf(engine).busy(undefined, {
    ...BRUNO,
    signal: page.signal,
  })
  const preparing = engine.prepare()

  page.abort()

  expect(codeOf(await open.opened)).toBe('internal')
  valueOf(await preparing)
})

test('a preparation beside another request’s open goes on when the open is refused', async () => {
  const engine = engineOf(useFixture())
  const open = await opensOf(engine).busy({
    attendees: ['teo'],
    similar: ['tt0000001'],
  })
  const preparing = engine.prepare()

  open.release()

  expect(codeOf(await open.opened)).toBe('invalid_usage')
  valueOf(await preparing)
})

test('a preparation beside another request’s open stops, and leaves its place, when its page goes away', async () => {
  const page = new AbortController()
  const { engine, rankings, open, preparing } = await besideAnOpen(
    useFixture(),
    {
      ...BRUNO,
      signal: page.signal,
    },
  )
  await rankings()

  page.abort()

  expect(codeOf(await preparing)).toBe('internal')
  open.release()
  valueOf(await open.opened)
  valueOf(await engine.prepare(OTHER))
})

test('a preparation beside another request’s open is not held for good by opens that keep coming', async () => {
  const { whole, open, preparing } = await besideAnOpen(useFixture())

  for (let i = 0; i < 6; i += 1) await whole()

  // The first one still computes.
  expect(codeOf(await preparing)).toBe('ok')
  open.release()
  valueOf(await open.opened)
})
