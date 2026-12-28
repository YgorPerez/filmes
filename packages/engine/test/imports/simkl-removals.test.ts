import { expect, test, vi } from 'vite-plus/test'
import {
  makeEngine,
  serviceSummary,
  simklService,
  syncService,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { SimklLogins, SimklSite } from '../sources/simkl-site.ts'

test('only a complete Simkl ID response can remove titles and advance the cursor', async () => {
  const f = useFixture()
  const site = new SimklSite().install()
  const logins = new SimklLogins(site, 'teo')
  const engine = makeEngine(f.vars, {
    services: [simklService(logins.connection, 0)],
  })
  const input = { person: 'teo', service: 'simkl' } as const
  const sync = () => engine.run(syncService({ ...input, asked: true }))
  try {
    site.put({
      kind: 'movies',
      simkl: 601,
      ids: { imdb: 'tt9000202' },
      title: 'The Last Tram',
      status: 'plantowatch',
    })
    expect(await sync()).toMatchObject({
      output: { status: 'synced', titles: 1 },
    })
    const cursor = logins.records.get('teo')!.cursor
    site.remove(601)
    for (const body of [
      { movies: [] },
      { shows: [], anime: [] },
      { movies: [], anime: [] },
      { movies: [], shows: [{ show: { ids: { simkl: 501 } } }] },
      null,
    ]) {
      site.answers.push(Response.json(site.activities()), Response.json(body))
      expect(await sync()).toMatchObject({ output: { status: 'failed' } })
      expect(logins.records.get('teo')).toMatchObject({
        cursor,
        failure: 'HTTP 200 invalid_response',
      })
      expect(await engine.run(serviceSummary(input))).toMatchObject({
        output: { titles: 1 },
      })
    }
    site.answers.push(
      Response.json(site.activities()),
      new Response('not json'),
    )
    expect(await sync()).toMatchObject({ output: { status: 'failed' } })
    expect(logins.records.get('teo')).toMatchObject({
      cursor,
      failure: 'resposta não é JSON',
    })
    expect(await sync()).toMatchObject({
      output: { status: 'synced', titles: 0 },
    })
  } finally {
    vi.unstubAllGlobals()
    await engine.dispose()
  }
})
