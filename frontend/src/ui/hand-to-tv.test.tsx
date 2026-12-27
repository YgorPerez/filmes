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
  send() {}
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
