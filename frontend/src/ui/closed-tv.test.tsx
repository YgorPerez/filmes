// @vitest-environment happy-dom
// Ver na TV and Assistir na TV on a computer whose Motor opens Finder on a TV
// where it is closed (#4937): the site between the server's socket and the
// Motor of the loopback.
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { use, useEffect, useState } from 'react'
import {
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vite-plus/test'
import { fakeCast } from '../../test/fake-cast'
import { fakeMotor } from './motor-tvs.fixture'
import { storyPlayer } from './player.fixture'
import { SendsAs, SendToTv } from './send-to-tv'
import { useHandToTv } from './use-hand-to-tv'

beforeAll(() =>
  Promise.all([
    import('./sending'),
    import('./tv-remote'),
    import('./ds/modal-dialog'),
  ]),
)

type Frame = Record<string, unknown>
class Socket {
  static OPEN = 1
  static all: Socket[] = []
  readyState = 1
  sent: Frame[] = []
  onopen?: () => void
  onmessage?: (event: { data: string }) => void
  constructor() {
    Socket.all.push(this)
    queueMicrotask(() => this.onopen?.())
  }
  send(data: string) {
    this.sent.push(JSON.parse(data) as Frame)
  }
  close() {
    this.readyState = 3
  }
}
const server = {
  says: (...frames: Frame[]) =>
    act(async () => {
      for (const frame of frames)
        Socket.all.at(-1)?.onmessage?.({ data: JSON.stringify(frame) })
    }),
  heard: () => Socket.all.at(-1)!.sent.splice(0),
}
async function press(name: string) {
  const button = await screen.findByRole('button', { name })
  await act(async () => fireEvent.click(button))
}
const dialog = (name: string) => screen.findByRole('dialog', { name })

const CODE = 'abcdefghijklmnopqrstuv'
const near = (more: Frame = {}) => ({
  type: 'nearby',
  tvs: ['TV da sala'],
  near: [{ service: 'TV da sala', near: '0011223344556677', ...more }],
})
const sala = { id: 'aabbccdd', name: 'TV da sala' }

const none: typeof fetch = async () => Response.json({})
let motor: ReturnType<typeof fakeMotor>
const withMotor = (...given: [Frame?, (typeof sala)[]?]) => {
  motor = fakeMotor(none, ...given)
  vi.stubGlobal('fetch', motor.fetcher)
}
beforeEach(() => {
  Socket.all = []
  vi.stubGlobal('WebSocket', Socket)
  withMotor()
})
afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const film = {
  held: 0,
  went: [] as string[],
}
const cast = { offered: true, start: vi.fn<() => void>() }
const accepted = vi.fn<() => void>()
const tell = vi.fn<(words: string) => void>()

/** The site's player, with Opções open and then closed by the row. */
function Player() {
  const [open, setOpen] = useState(true)
  const { dialog, look, lists, list } = useHandToTv({
    player: {
      ...storyPlayer,
      toTv: {
        ...storyPlayer.toTv,
        ready: () => true,
        hold: async () => {
          film.held += 1
          return 754_000
        },
        goOn: () => void film.went.push('here'),
        handOver: () => void film.went.push('tv'),
      },
    },
    film: 'tt9000101',
    details: { title: 'Maré Baixa' } as never,
    tv: { viewer: { household: 'casa-do-bruno', person: 'bruno' }, accepted },
    tell,
    cast,
  })
  useEffect(() => (open ? look() : undefined), [open, look])
  return (
    <>
      {lists && (
        <button onClick={() => list(() => setOpen(false))}>Ver na TV</button>
      )}
      {dialog}
    </>
  )
}
async function player() {
  film.held = 0
  film.went = []
  cast.start.mockClear()
  accepted.mockClear()
  tell.mockClear()
  render(<Player />)
  await press('Ver na TV')
  await waitFor(() => expect(motor.heard()).toHaveLength(1))
  await server.says({ type: 'tvs', tvs: [] })
}

it('opens Finder on a closed TV with its code, and hands the film over from its place', async () => {
  await player()
  await motor.says(near())
  // The film goes on until she picks.
  expect(film.held).toBe(0)
  await press('TV da sala · abrir o Finder')
  expect(film.held).toBe(1)
  await waitFor(() =>
    expect(motor.heard().at(-1)).toEqual({
      do: 'pair',
      tv: 'new:TV da sala',
      name: 'TV da sala',
      service: 'TV da sala',
    }),
  )
  await motor.says({ type: 'setup', step: 'code' })
  await dialog('Código de TV da sala')
  fireEvent.change(screen.getByLabelText('Código que está na TV'), {
    target: { value: 'ab 12 cd' },
  })
  await press('Confirmar')
  await waitFor(() =>
    expect(motor.heard()).toEqual([{ do: 'code', code: 'AB12CD' }]),
  )
  server.heard()
  await motor.says({ type: 'setup', step: 'done' })
  expect(server.heard()).toContainEqual({ type: 'call' })
  await server.says({ type: 'call', code: CODE })
  await waitFor(() =>
    expect(motor.heard()).toEqual([
      { do: 'launch', tv: 'new:TV da sala', code: CODE },
    ]),
  )
  await server.says(
    { type: 'called', tv: sala.id, name: sala.name },
    { type: 'connected', tv: sala.id, name: sala.name, accepts: ['place'] },
    { type: 'idle' },
  )
  await waitFor(() =>
    expect(motor.heard()[0]).toMatchObject({
      do: 'tie',
      from: 'new:TV da sala',
      tv: sala.id,
    }),
  )
  expect(server.heard()).toContainEqual({
    type: 'title',
    film: 'tt9000101',
    position: 754_000,
  })
  expect(accepted).not.toHaveBeenCalled()
  await server.says({ type: 'title', answer: 'opening' })
  expect(accepted).toHaveBeenCalledOnce()
  expect(film.went).toEqual(['tv'])
})

it('a TV that does not answer leaves the film here, and offers the Chromecast', async () => {
  await player()
  await motor.says(near({ tv: sala.id, name: sala.name }))
  await press('TV da sala · abrir o Finder')
  await server.says({ type: 'call', code: CODE })
  await motor.says({ type: 'launch', step: 'away' })
  await dialog('O filme não foi para a TV')
  await screen.findByText(/^TV da sala não respondeu/)
  expect(film.went).toEqual([])
  await press('Chromecast pelo Chrome')
  expect(film.went).toEqual(['here'])
  expect(cast.start).toHaveBeenCalledOnce()
  expect(accepted).not.toHaveBeenCalled()
})

it('a TV is listed once while Finder is open on it', async () => {
  await player()
  await motor.says(near({ tv: sala.id, name: sala.name }))
  await screen.findByRole('button', { name: 'TV da sala · abrir o Finder' })
  await server.says({ type: 'tvs', tvs: [sala] })
  await screen.findByRole('button', { name: 'TV da sala · Finder' })
  expect(screen.queryByRole('button', { name: /abrir o Finder$/ })).toBeNull()
})

it('closing the list ends the search, and the film never stops', async () => {
  await player()
  await press('Cancelar')
  await waitFor(() => expect(motor.heard()).toEqual([{ do: 'cancel' }]))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(film.held).toBe(0)
})

it('an older Motor says so, and the Chromecast stays in the list', async () => {
  withMotor({ service: 'filmes-motor' })
  render(<Player />)
  await press('Ver na TV')
  await screen.findByText(/^Atualize o Motor do filmes/)
  await press('Chromecast pelo Chrome')
  expect(screen.queryByRole('dialog')).toBeNull()
})

const page = () =>
  render(
    <SendsAs household="casa-do-bruno" person="bruno">
      <SendToTv
        title={{ film: 'tt9000101', household: 'casa-do-bruno' }}
        accepted={accepted}
      />
    </SendsAs>,
  )

it("a title's page opens the list too, and searches only while it is open", async () => {
  accepted.mockClear()
  page()
  await screen.findByRole('button', { name: 'Assistir na TV' })
  await server.says({ type: 'tvs', tvs: [] })
  expect(motor.heard()).toEqual([])
  await press('Assistir na TV')
  await waitFor(() =>
    expect(motor.heard()).toEqual([
      { do: 'search', household: 'casa-do-bruno' },
    ]),
  )
  await motor.says(near({ tv: sala.id, name: sala.name }))
  await press('TV da sala · abrir o Finder')
  await server.says({ type: 'call', code: CODE })
  await waitFor(() =>
    expect(motor.heard().at(-1)).toEqual({
      do: 'launch',
      tv: sala.id,
      code: CODE,
    }),
  )
  await server.says(
    { type: 'called', tv: sala.id, name: sala.name },
    { type: 'connected', tv: sala.id, name: sala.name, accepts: ['place'] },
    { type: 'idle' },
  )
  // No place of its own: the TV starts where the server knows.
  expect(server.heard()).toContainEqual({ type: 'title', film: 'tt9000101' })
  await server.says({ type: 'title', answer: 'opening' })
  expect(accepted).toHaveBeenCalledOnce()
})

it('a browser that never met a Motor does not touch the loopback', async () => {
  localStorage.clear()
  page()
  await waitFor(() => expect(Socket.all).toHaveLength(1))
  await server.says({ type: 'tvs', tvs: [sala] })
  await press('Assistir na TV')
  await dialog('Esperando TV da sala…')
  expect(motor.heard()).toEqual([])
})

it.each([
  ['absent APK', 'sent'],
  ['incompatible receiver', 'unsupported'],
  ['failed launch', 'away'],
])('casts from the title page after %s (#5590)', async (_, step) => {
  vi.resetModules()
  document.documentElement.dataset.cast = '0A1B2C3D'
  const { context, device, says, end } = fakeCast()
  vi.stubGlobal('chrome', {})
  vi.stubGlobal('cast', {
    framework: { CastContext: { getInstance: () => context } },
  })
  vi.spyOn(document.head, 'append').mockImplementation(() => {
    queueMicrotask(() =>
      (
        Reflect.get(globalThis, '__onGCastApiAvailable') as (
          there: boolean,
        ) => void
      )(true),
    )
  })
  const casts: unknown[] = []
  motor = fakeMotor(async (url, init) => {
    if (!(url as string).endsWith('/transmissao')) return Response.json({})
    casts.push(JSON.parse(init!.body as string))
    return Response.json({ code: 'uma' })
  })
  vi.stubGlobal('fetch', motor.fetcher)
  onTestFinished(() => void delete document.documentElement.dataset.cast)
  const { SendsAs, SendToTv } = await import('./send-to-tv')
  const { TvSends } = await import('./tv-sends')
  const Remote = () => use(TvSends)?.remote && <p>Controle</p>
  render(
    <SendsAs household="casa-do-bruno" person="bruno">
      <SendToTv
        title={{
          film: 'tt9000101',
          household: 'casa-do-bruno',
          details: { title: 'Maré Baixa' } as never,
        }}
      />
      <Remote />
    </SendsAs>,
  )
  await press('Assistir na TV')
  await server.says({ type: 'tvs', tvs: [] })
  await motor.says(near({ tv: sala.id, name: sala.name }))
  const open = await screen.findByRole('button', {
    name: 'TV da sala · abrir o Finder',
  })
  // An absent APK looks like a delivered command with no call back.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    await act(async () => fireEvent.click(open))
    await server.says({ type: 'call', code: CODE })
    const reply = motor.says({ type: 'launch', step })
    await vi.advanceTimersToNextTimerAsync()
    await reply
    expect(screen.queryByText('O filme não foi para a TV') === null).toBe(
      step === 'sent',
    )
    if (step === 'sent') {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20_000)
      })
    }
  } finally {
    vi.useRealTimers()
  }
  await dialog('O filme não foi para a TV')
  await press('Chromecast pelo Chrome')
  await waitFor(() => expect(device.messages).toEqual([{ type: 'hello' }]))
  // The server looks for the file while the receiver starts (#4334).
  expect(casts).toEqual([
    { household: 'casa-do-bruno', film: 'tt9000101', early: {} },
  ])
  await act(async () => says({ type: 'idle' }))
  await waitFor(() =>
    expect(device.messages).toContainEqual(
      expect.objectContaining({
        type: 'title',
        film: 'tt9000101',
        code: 'uma',
        named: { title: 'Maré Baixa' },
      }),
    ),
  )
  await act(async () => says({ type: 'title', answer: 'opening' }))
  await screen.findByText('Controle')
  expect(screen.queryByRole('dialog')).toBeNull()
  // A late response from the installed app cannot take back the title.
  await server.says(
    { type: 'called', tv: sala.id, name: sala.name },
    { type: 'connected', tv: sala.id, name: sala.name, accepts: ['place'] },
    { type: 'idle' },
  )
  expect(server.heard().filter(({ type }) => type === 'title')).toEqual([])
  expect(device.messages.filter(({ type }) => type === 'title')).toHaveLength(1)
  expect(screen.getByText('Controle')).toBeTruthy()
  // The session ends for good, and its remote with it.
  await act(async () => end())
  expect(screen.queryByText('Controle')).toBeNull()
})

/** Chrome on an Android phone, where no Motor runs. */
function onPhone(answer: object = { handoff: 'h'.repeat(32) }, status = 200) {
  localStorage.clear()
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
    'Mozilla/5.0 (Linux; Android 16; K) Chrome/148 Mobile Safari',
  )
  const asked: Frame[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/continuar')) {
      asked.push(JSON.parse(init!.body as string) as Frame)
      return Response.json(answer, { status })
    }
    return Response.json({})
  })
  const went = vi.spyOn(location, 'assign').mockReturnValue()
  return { asked, went }
}
const BY_APP = 'Outra TV, pelo app do Finder'
const missingApp = () =>
  act(async () => {
    location.hash = 'sem-o-app'
    dispatchEvent(new Event('hashchange'))
  })

it('on a phone the app takes the film from its place, and it waits here until she comes back', async () => {
  const { asked, went } = onPhone()
  film.held = 0
  film.went = []
  render(<Player />)
  await press('Ver na TV')
  await press(BY_APP)
  await dialog('O filme vai para a TV pelo app do Finder.')
  expect(film.held).toBe(1)
  expect(asked).toMatchObject([
    { film: 'tt9000101', household: 'casa-do-bruno', position: 754_000 },
  ])
  expect(went.mock.calls).toEqual([
    [
      expect.stringMatching(
        /^intent:\/\/play\/tt9000101\?continuar=h{32}&tv#Intent;/,
      ),
    ],
  ])
  expect(film.went).toEqual([])
  await press('Continuar aqui')
  expect(film.went).toEqual(['here'])
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('without the app the film goes on here, and the page says so', async () => {
  onPhone()
  film.went = []
  tell.mockClear()
  render(<Player />)
  await press('Ver na TV')
  await press(BY_APP)
  await dialog('O filme vai para a TV pelo app do Finder.')
  await missingApp()
  expect(film.went).toEqual(['here'])
  expect(tell.mock.calls[0]?.[0]).toMatch(/^O app do Finder não está/)
  expect(location.hash).toBe('')
})

it("a title's page goes by the app too, and says when it is not there", async () => {
  const { asked, went } = onPhone()
  page()
  await press('Assistir na TV')
  await press(BY_APP)
  await waitFor(() => expect(went).toHaveBeenCalledOnce())
  expect(asked).toMatchObject([{ film: 'tt9000101', position: 0 }])
  expect(screen.queryByRole('dialog')).toBeNull()
  await missingApp()
  await screen.findByRole('dialog', { name: /^O app do Finder não está/ })
})

it.each([
  ['no place in its answer', {}, 200, 'error', 'no_handoff'],
  ['its refusal', { error: 'x' }, 503, 'refused_503', 'http_503'],
])(
  'a place the server did not hold opens nothing, and leaves %s as the reason',
  async (_, answer, status, code, reason) => {
    const { went } = onPhone(answer, status)
    const send = vi.fn<(failure: object, watchers: readonly string[]) => void>()
    const { receiveFailures } = await import('@filmes/finder/failure-report')
    onTestFinished(receiveFailures({ send, leaves: async () => true }))
    film.went = []
    render(<Player />)
    await press('Ver na TV')
    await press(BY_APP)
    await waitFor(() => expect(film.went).toEqual(['here']))
    expect(went).not.toHaveBeenCalled()
    expect(send.mock.calls).toEqual([
      [
        {
          operation: 'action',
          code,
          steps: [{ step: 'to_app', ago: 0, reason }],
        },
        ['bruno'],
      ],
    ])
  },
)

it('Controlar TV undoes a TV of this computer', async () => {
  withMotor(undefined, [sala])
  const { default: TvRemote } = await import('./tv-remote')
  const { createRootRoute, createRouter, RouterContextProvider } =
    await import('@tanstack/react-router')
  const { QueryClient, QueryClientProvider } =
    await import('@tanstack/react-query')
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterContextProvider
        router={createRouter({ routeTree: createRootRoute() })}
      >
        <TvRemote
          household="casa-do-bruno"
          person="bruno"
          close={() => undefined}
        />
      </RouterContextProvider>
    </QueryClientProvider>,
  )
  await press('Não abrir mais o Finder em TV da sala')
  await waitFor(() =>
    expect(motor.heard()).toEqual([{ do: 'forget', tv: sala.id }]),
  )
  await motor.says({ type: 'setups', tvs: [] })
  expect(screen.queryByText(/^Este computador abre/)).toBeNull()
})
