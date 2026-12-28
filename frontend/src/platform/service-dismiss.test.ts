// "Dispensar" on the screen of the connected services (#4196), over the app's own engine and an API in memory
// (`simkl-site.ts`). One app a file: the engine of the site is one a process.
import { afterEach, expect, test, vi } from 'vite-plus/test'

vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { appOver } from '../../test/service-app'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

test('she takes a title with no place off the list, and it stays off', async () => {
  const { site, post, connect, view } = await appOver(useFixture())
  site.put({
    kind: 'movies',
    simkl: 602,
    ids: { imdb: 'tt9999901' },
    title: 'Lost Film',
    status: 'completed',
  })
  await connect()
  expect((await view('simkl'))!.waiting).toMatchObject([{ key: 'simkl:602' }])
  const asked = { servico: 'simkl' }
  expect(await post('/servicos/dispensar', asked)).toBe(
    '/servicos?servico=simkl&erro=falha',
  )
  expect(
    await post('/servicos/dispensar', { ...asked, titulo: 'simkl:602' }),
  ).toBe('/servicos?servico=simkl&feito=dispensado')
  expect((await view('simkl'))!.waiting).toEqual([])
  await post('/servicos/sincronizar', asked)
  expect((await view('simkl'))!.waiting).toEqual([])
})
