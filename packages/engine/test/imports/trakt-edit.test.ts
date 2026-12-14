// Editing and deleting a watch her Trakt gave (#1745, map #1740): with her
// Trakt connected, the change is kept in her file and goes to Trakt (a
// Nota to /sync/ratings, a day and a delete to /sync/history), so its next
// read does not bring the watch back; when Trakt fails, the change stays.
// Trakt answers from recordings this test writes, never the network: a POST
// with no recording of its exact body is a failure.
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  history,
  importTrakt,
  makeEngine,
  reloadTrakt,
  TRAKT_REVOKED,
  traktWatchEdit,
  traktWatchRemove,
  type Engine,
  type HistoryItem,
  type Outcome,
  type TraktConnection,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from './zip.ts'

const AUTHOR = { name: 'Teo', email: 'teo@example.org' }

/** Teo's Raw Export: O Farol de Areia seen on 2025-02-03 (play
 * 1111111111) and rated 9, Maré Baixa rated 1. */
const withTeo = async (fixture: Fixture) => {
  const file = (name: string) =>
    readFileSync(join(ROOT, 'tests/fixture/trakt', name))
  await fixture.ok(
    importTrakt({
      person: 'teo',
      original: 'trakt.zip',
      content: zipOf([
        ['ratings-movies.json', file('ratings-movies.json')],
        ['watched-history-1.json', file('watched-history-1.json')],
      ]),
      author: AUTHOR,
    }),
  )
}

type Post = { path: string; body: unknown; response: unknown }

/** Recordings of Trakt's answers to exactly these POSTs. */
const recordings = (posts: readonly Post[]) => {
  const dir = mkdtempSync(join(tmpdir(), 'trakt-edit-'))
  mkdirSync(join(dir, 'trakt'))
  for (const { path, body, response } of posts) {
    const hash = createHash('sha256')
      .update(JSON.stringify(body))
      .digest('hex')
      .slice(0, 12)
    const kind = path.slice('/sync/'.length).replace('/', '-')
    writeFileSync(
      join(dir, 'trakt', `post-${kind}-${hash}.json`),
      JSON.stringify({ request: { path, body }, response }),
    )
  }
  return dir
}

const engineFor = (
  fixture: Fixture,
  dir: string,
  token: string | null | typeof TRAKT_REVOKED = 'fixture-token',
  connected = true,
): Engine => {
  const connection: TraktConnection = {
    clientId: 'fixture',
    accessToken: async () => token,
    connected: async (person) => connected && person === 'teo',
  }
  return makeEngine(
    { ...fixture.vars, FILMES_GRAVACOES: dir },
    { trakt: connection },
  )
}

const using = async <A>(engine: Engine, task: (e: Engine) => Promise<A>) => {
  try {
    return await task(engine)
  } finally {
    await engine.dispose()
  }
}

/** The output of a run that must succeed. */
const ok = async <A>(running: Promise<Outcome<A>>): Promise<A> => {
  const done = await running
  if (done.exitCode !== 0) throw new Error(JSON.stringify(done.output))
  return done.output
}

const traktItems = (engine: Engine) =>
  ok(engine.run(history({ person: 'teo', viewer: 'teo' }))).then(({ items }) =>
    items.filter((item) => item.source.kind === 'trakt'),
  )

const farol = (items: readonly HistoryItem[]) =>
  items.find((item) => item.title === 'O Farol de Areia')

const NONE_MISSING = { not_found: { movies: [] } }

test('a new day and Nota go to Trakt and stay in her Histórico', async () => {
  const fixture = useFixture()
  await withTeo(fixture)
  const dir = recordings([
    {
      path: '/sync/history/remove',
      body: { ids: [1111111111] },
      response: { deleted: { movies: 1 }, ...NONE_MISSING },
    },
    {
      path: '/sync/history',
      body: {
        movies: [
          {
            ids: { imdb: 'tt9000101' },
            watched_at: '2025-03-01T12:00:00.000Z',
          },
        ],
      },
      response: { added: { movies: 1 }, ...NONE_MISSING },
    },
    {
      path: '/sync/ratings',
      body: {
        movies: [
          {
            ids: { imdb: 'tt9000101' },
            rating: 7,
            rated_at: '2025-03-01T12:00:00.000Z',
          },
        ],
      },
      response: { added: { movies: 1 }, ...NONE_MISSING },
    },
  ])
  const { result, after } = await using(
    engineFor(fixture, dir),
    async (engine) => {
      const before = farol(await traktItems(engine))!
      expect(before).toMatchObject({ day: '2025-02-03', rating: 9 })
      const result = await ok(
        engine.run(
          traktWatchEdit({
            person: 'teo',
            id: before.id,
            watched: '2025-03-01',
            rating: 7,
            author: AUTHOR,
          }),
        ),
      )
      // Her Trakt Fatos loaded again from her exports, as the app's start
      // does: the edit is in her file and holds.
      await ok(engine.run(reloadTrakt))
      return { result, after: farol(await traktItems(engine)) }
    },
  )

  expect(result).toEqual({ person: 'teo', id: after!.id, sent: true })
  expect(after).toMatchObject({ day: '2025-03-01', rating: 7, editable: true })
})

test('a delete takes the play and the Nota out of Trakt', async () => {
  const fixture = useFixture()
  await withTeo(fixture)
  const dir = recordings([
    {
      path: '/sync/history/remove',
      body: { ids: [1111111111] },
      response: { deleted: { movies: 1 }, ...NONE_MISSING },
    },
    {
      path: '/sync/ratings/remove',
      body: { movies: [{ ids: { imdb: 'tt9000101' } }] },
      response: { deleted: { movies: 1 }, ...NONE_MISSING },
    },
  ])
  const { result, items } = await using(
    engineFor(fixture, dir),
    async (engine) => {
      const id = farol(await traktItems(engine))!.id
      const result = await ok(
        engine.run(traktWatchRemove({ person: 'teo', id, author: AUTHOR })),
      )
      return { result, items: await traktItems(engine) }
    },
  )

  expect(result.sent).toBe(true)
  expect(farol(items)).toBeUndefined()
  // Maré Baixa stays.
  expect(items.length).toBeGreaterThan(0)
})

test('when Trakt fails, the change stays here with a warning', async () => {
  const fixture = useFixture()
  await withTeo(fixture)
  const { result, after } = await using(
    engineFor(fixture, recordings([])),
    async (engine) => {
      const id = farol(await traktItems(engine))!.id
      const result = await ok(
        engine.run(
          traktWatchEdit({ person: 'teo', id, rating: 5, author: AUTHOR }),
        ),
      )
      return { result, after: farol(await traktItems(engine)) }
    },
  )

  expect(result.sent).toBe(false)
  expect(result.warnings).toEqual([
    expect.stringContaining('o envio ao Trakt falhou'),
  ])
  expect(after).toMatchObject({ day: '2025-02-03', rating: 5 })
})

test('a refused grant asks her to reconnect and keeps the change', async () => {
  const fixture = useFixture()
  await withTeo(fixture)
  const { result, items } = await using(
    engineFor(fixture, recordings([]), TRAKT_REVOKED),
    async (engine) => {
      const id = farol(await traktItems(engine))!.id
      const result = await ok(
        engine.run(traktWatchRemove({ person: 'teo', id, author: AUTHOR })),
      )
      return { result, items: await traktItems(engine) }
    },
  )

  expect(result).toMatchObject({
    sent: false,
    warnings: [expect.stringContaining('reconecte o Trakt')],
  })
  expect(farol(items)).toBeUndefined()
})

test('without her Trakt connected, a Trakt watch is not hers to change', async () => {
  const fixture = useFixture()
  await withTeo(fixture)
  const done = await using(
    engineFor(fixture, recordings([]), null, false),
    async (engine) => {
      const id = farol(await traktItems(engine))!.id
      return engine.run(
        traktWatchEdit({ person: 'teo', id, rating: 5, author: AUTHOR }),
      )
    },
  )

  expect(done.exitCode).not.toBe(0)
  expect(done.output).toMatchObject({
    error: { code: 'invalid_usage', reason: 'trakt_not_linked' },
  })
})

test('a watch from another source is no Trakt watch', async () => {
  const fixture = useFixture()
  const done = await using(engineFor(fixture, recordings([])), async (engine) =>
    engine.run(
      traktWatchRemove({
        person: 'teo',
        id: 'trakt:000000000000',
        author: AUTHOR,
      }),
    ),
  )

  expect(done.output).toMatchObject({ error: { code: 'not_found' } })
})
