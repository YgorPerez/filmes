import { Effect } from 'effect'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  Fetch,
  makeEngine,
  markEpisodes,
  syncServices,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { FakeService } from './fake-service.ts'
import { traktPage } from './trakt-paging.ts'

test.each(['episode history', 'write'])(
  'a Trakt rate limit on %s stops explicit sync until Retry-After',
  async (step) => {
    const fixture = useFixture()
    const person = 'teo'
    // One the Finder has no record of yet gets no play in the first hour.
    fixture.docs.write(
      `connected-services/${person}/trakt-limits.json`,
      '{"since":0}\n',
    )
    const { connection } = new FakeService({ id: 'trakt' }).connect(person)
    const engine = makeEngine(
      { ...fixture.vars, FILMES_GRAVACOES: undefined },
      { trakt: connection },
    )
    onTestFinished(() => engine.dispose())
    vi.useFakeTimers({ toFake: ['Date'] })
    onTestFinished(() => void vi.useRealTimers())
    vi.setSystemTime(new Date('2026-11-20T11:00:00Z'))
    const writing = step === 'write'
    const result = await engine.run(
      markEpisodes({ person, show: 'tt9050701', episodes: ['tt9050711'] }),
    )
    expect(result.exitCode).toBe(0)
    const limit = writing ? 9 : 4
    const delay = writing ? 'Fri, 20 Nov 2026 11:01:00 GMT' : '60'
    let calls = 0
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementation(async (url, init) =>
        ++calls === limit
          ? new Response(null, {
              status: 429,
              headers: { 'Retry-After': delay },
            })
          : init?.method === 'POST'
            ? Response.json({ not_found: { episodes: [] } })
            : traktPage(new URL(new Request(url).url), []),
      )
    const sync = async () => {
      const result = await engine.run(
        syncServices({ person, asked: true }).pipe(
          Effect.provideService(Fetch, fetch),
        ),
      )
      expect(result.exitCode).toBe(0)
    }
    await sync()
    expect(fetch).toHaveBeenCalledTimes(limit)
    vi.setSystemTime(Date.now() + 59_999)
    await sync()
    expect(fetch).toHaveBeenCalledTimes(limit)
    vi.setSystemTime(Date.now() + 1)
    await sync()
    // The mark has no day: her history is read again for its play's number.
    expect(fetch).toHaveBeenCalledTimes(limit + 9 + 8)
  },
)
