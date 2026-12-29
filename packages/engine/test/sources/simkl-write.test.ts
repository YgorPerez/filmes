import { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  Fetch,
  makeEngine,
  simklService,
  type ServiceChange,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'

const show = { ids: { imdb: 'tt9050701' }, kind: 'show' } as const
const at = '2026-11-12T12:00:00Z'
const episode = (number: number): ServiceChange => ({
  change: 'watched',
  title: { ...show, kind: 'episode', season: 1, number },
  at,
})
const useServices = () => {
  const engine = makeEngine(useFixture().vars)
  const posts: Array<{ path: string; body: unknown }> = []
  const replies: Response[] = []
  const fetch: typeof globalThis.fetch = async (url, init) => {
    const request = new Request(url, init)
    expect(request.method).toBe('POST')
    posts.push({
      path: new URL(request.url).pathname,
      body: await request.json(),
    })
    return (
      replies.shift() ??
      Response.json(
        {
          added: { episodes: 2 },
          not_found: { movies: [], shows: [], episodes: [] },
        },
        { status: 201 },
      )
    )
  }
  const service = simklService(
    {
      clientId: 'fixture',
      accessToken: async () => 'read',
      writeToken: async () => 'write',
    },
    0,
  )
  const write = (person: string, changes: readonly ServiceChange[]) =>
    service.write(person, changes).pipe(Effect.provideService(Fetch, fetch))
  return { posts, engine, write, replies }
}

test('Simkl batches specific episodes and leaves free accounts on one watch', async () => {
  const { posts, engine, write } = useServices()
  try {
    const result = await engine.run(
      write('teo', [episode(1), episode(2), episode(1)]),
    )
    expect(result.output).toEqual({ leftOut: [] })
    expect(posts).toEqual([
      {
        path: '/sync/history',
        body: {
          shows: [
            {
              ids: show.ids,
              seasons: [
                {
                  number: 1,
                  episodes: [
                    { number: 1, watched_at: at },
                    { number: 2, watched_at: at },
                  ],
                },
              ],
            },
          ],
        },
      },
    ])
  } finally {
    await engine.dispose()
  }
})

test('Simkl requires a write grant and reports its 20 second write lock', async () => {
  const { posts, engine, write, replies } = useServices()
  try {
    const readOnly = simklService(
      { clientId: 'fixture', accessToken: async () => 'read' },
      0,
    )
    expect(
      (await engine.run(readOnly.write('teo', [episode(1)]))).output,
    ).toBeNull()
    expect(posts).toEqual([])
    replies.push(Response.json({ error: 'rate_limit' }, { status: 400 }))
    const result = await engine.run(
      write('teo', [episode(1)]).pipe(
        Effect.catchTag('SourceFailure', (failure) =>
          Effect.succeed(failure.retryAfter),
        ),
      ),
    )
    expect(result.output).toBe(20)
  } finally {
    await engine.dispose()
  }
})

test('a state and a rating have their own endpoints and unknown titles are left out', async () => {
  const { posts, engine, write, replies } = useServices()
  try {
    const change = { change: 'rated', title: show, rating: 9, at } as const
    const state = { change: 'state', title: show, state: 'paused', at } as const
    await engine.run(write('teo', [change, state]))
    expect(posts).toEqual([
      {
        path: '/sync/ratings',
        body: { shows: [{ ids: show.ids, rating: 9, rated_at: at }] },
      },
      {
        path: '/sync/add-to-list',
        body: { shows: [{ ids: show.ids, to: 'hold' }] },
      },
    ])
    replies.push(
      Response.json({ not_found: { movies: [], shows: [{ ids: show.ids }] } }),
    )
    expect((await engine.run(write('teo', [change]))).output).toEqual({
      leftOut: [change],
    })
  } finally {
    await engine.dispose()
  }
})
