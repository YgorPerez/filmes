// Her answers to a connected service on the page (#4196): a stopped deletion, and the undo of what the Finder sent, over the
// app's own engine and a Trakt in memory that adds a play for each send. No request reaches the network.
import { afterEach, expect, test, vi } from 'vite-plus/test'

// The sqlite store, as in production.
vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { appOver } from '../../test/service-app'
import { appEngine } from './engine'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('she answers a stopped deletion on the page, and undoes what the Finder sent (#4196)', async () => {
  const fixture = useFixture()
  // One the Finder has no record of yet gets no play in the first hour.
  fixture.docs.write(
    'connected-services/vera/trakt-limits.json',
    '{"since":0}\n',
  )
  const { trakt, connectTrakt, post, view } = await appOver(fixture, {
    FILMES_TRAKT_CLIENT_ID: 'public',
  })
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const hers = Array.from({ length: 30 }, (_, i) =>
    trakt.watch(
      'movies',
      `tt77000${String(i).padStart(2, '0')}`,
      '2026-01-02T12:00:00.000Z',
    ),
  )
  expect(await connectTrakt()).toBe('/servicos?servico=trakt')
  await vi.waitFor(
    async () =>
      expect(await view('trakt')).toMatchObject({
        connected: true,
        syncing: false,
        undo: { changes: expect.any(Number), checks: true, running: false },
      }),
    10_000,
  )
  const sent = trakt.plays.filter((play) => !hers.includes(play))
  expect(sent.length).toBeGreaterThan(0)

  // Her account there is all but empty at once.
  const all = trakt.plays
  trakt.plays = []
  await post('/servicos/sincronizar', { servico: 'trakt' })
  await vi.waitFor(
    async () =>
      expect(await view('trakt')).toMatchObject({
        stopped: { id: expect.any(String) },
      }),
    10_000,
  )
  const { stopped } = (await view('trakt'))!
  // An answer to another question, or none, answers nothing.
  expect(
    await post('/servicos/responder', {
      servico: 'trakt',
      parada: 'another',
      resposta: 'tirar',
    }),
  ).toBe('/servicos?servico=trakt&erro=mudou')
  expect(
    await post('/servicos/responder', {
      servico: 'trakt',
      parada: stopped!.id,
      resposta: 'talvez',
    }),
  ).toBe('/servicos?servico=trakt&erro=falha')
  expect((await view('trakt'))?.stopped).toEqual(stopped)
  log.mockClear()

  // It was a mistake there, and Trakt has it back.
  trakt.plays = all
  expect(
    await post('/servicos/responder', {
      servico: 'trakt',
      parada: stopped!.id,
      resposta: 'devolver',
    }),
  ).toBe('/servicos?servico=trakt&feito=mantida')
  await vi.waitFor(
    async () =>
      expect(await view('trakt')).toMatchObject({
        stopped: null,
        syncing: false,
      }),
    10_000,
  )

  expect(await post('/servicos/desfazer', { servico: 'trakt' })).toMatch(
    /^\/servicos\?servico=trakt/,
  )
  await vi.waitFor(
    async () => expect((await view('trakt'))?.undo ?? null).toBeNull(),
    10_000,
  )
  // Every play of hers stays, and only the Finder's go.
  const ids = (plays: readonly { id: number }[]) =>
    plays.map(({ id }) => id).toSorted((a, b) => a - b)
  expect(ids(trakt.plays)).toEqual(ids(hers))
  expect(log.mock.calls).toEqual([])
  await appEngine().dispose()
})
