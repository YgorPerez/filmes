// @vitest-environment happy-dom
// What Opções offers of the TVs in the site's player: Ver na TV with one open
// (#3768), and the guide with none (#4027).
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import {
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from 'vite-plus/test'
import { useHandToTv } from './use-hand-to-tv'
import { storyPlayer as player } from './player.fixture'

beforeAll(() =>
  Promise.all([import('./tv-remote'), import('./ds/modal-dialog')]),
)

let sockets: Socket[]
class Socket {
  static OPEN = 1
  readyState = 1
  onmessage?: (event: { data: string }) => void
  constructor() {
    sockets.push(this)
  }
  sent: object[] = []
  send(data: string) {
    this.sent.push(JSON.parse(data) as object)
  }
  close() {}
  says(frame: object) {
    act(() => this.onmessage?.({ data: JSON.stringify(frame) }))
  }
}

beforeEach(() => {
  sockets = []
  vi.stubGlobal('WebSocket', Socket)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('offers the guide only once no TV is known to be open, and Ver na TV only with one', async () => {
  const { result } = renderHook(() =>
    useHandToTv({
      player,
      film: 'tt9000101',
      tv: {
        viewer: { household: 'casa-do-bruno', person: 'bruno' },
        accepted: () => undefined,
      },
      tell: () => undefined,
    }),
  )
  let close: (() => void) | undefined
  void act(() => (close = result.current.look()))
  await waitFor(() => expect(sockets).toHaveLength(1))
  // Nobody said yet which TVs are open.
  expect(result.current.offered).toBeUndefined()
  sockets[0]!.says({ type: 'tvs', tvs: [] })
  expect(result.current.offered).toBe('guide')
  sockets[0]!.says({
    type: 'tvs',
    tvs: [{ id: 'aabbccdd', name: 'TV da sala' }],
  })
  expect(result.current.offered).toBe('tv')
  act(() => close?.())
  expect(result.current.offered).toBeUndefined()
})

it('hands the current position only to the selected Finder TV even with a namesake', async () => {
  const accepted = vi.fn<() => void>()
  const { result } = renderHook(() =>
    useHandToTv({
      player,
      film: 'tt9000101',
      tv: { viewer: { household: 'casa-do-bruno', person: 'bruno' }, accepted },
      tell: () => undefined,
    }),
  )
  act(() => void result.current.look())
  await waitFor(() => expect(sockets).toHaveLength(1))
  const socket = sockets[0]!
  const tvs = [
    { id: 'aabbccdd', name: 'Sala' },
    { id: 'eeff0011', name: 'Sala' },
  ]
  socket.says({ type: 'tvs', tvs, cast: true })
  expect(result.current.tvs).toEqual(tvs)
  await act(async () => result.current.start(() => undefined, 'eeff0011'))
  expect(socket.sent).toEqual([{ type: 'control', id: 'eeff0011' }])
  socket.says({
    type: 'connected',
    tv: 'eeff0011',
    name: 'Sala',
    accepts: ['place'],
  })
  socket.says({ type: 'idle' })
  expect(socket.sent.at(-1)).toEqual({
    type: 'title',
    film: 'tt9000101',
    position: 754_000,
  })
  expect(accepted).not.toHaveBeenCalled()
  socket.says({ type: 'title', answer: 'opening' })
  expect(accepted).toHaveBeenCalledOnce()
})
