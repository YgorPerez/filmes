// @vitest-environment happy-dom
// Transmitir in Opções (#4029): Finder's own only on a site with a receiver,
// and only with a device there. The rest is in `cast-link.test.ts`.
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import {
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from 'vite-plus/test'
import { fakeCast } from '../../test/fake-cast'
import { storyPlayer as player } from './player.fixture'

beforeAll(() =>
  Promise.all([import('./tv-remote'), import('./ds/modal-dialog')]),
)
/** What the page loads, which is never fetched here. */
let scripts: string[]
beforeEach(() => {
  vi.resetModules()
  scripts = []
  vi.spyOn(document.head, 'append').mockImplementation((script) => {
    scripts.push((script as HTMLScriptElement).src)
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  delete document.documentElement.dataset.cast
  vi.restoreAllMocks()
})

const opened = async () => {
  const { useCastToTv } = await import('./use-hand-to-tv')
  return renderHook(() =>
    useCastToTv({
      player,
      film: 'tt9000101',
      tv: {
        viewer: { household: 'casa-do-bruno', person: 'bruno' },
        accepted: () => undefined,
      },
      tell: () => undefined,
    }),
  )
}

it("without a receiver's id, Transmitir stays Google's and nothing of ours loads", async () => {
  vi.stubGlobal('chrome', {})
  const { result } = await opened()
  act(() => void result.current.look())
  expect(result.current).toMatchObject({ own: false, offered: false })
  expect(scripts).toEqual([])
})

it('with one, ours replaces it, and is offered only while there is a Chromecast', async () => {
  document.documentElement.dataset.cast = '0A1B2C3D'
  const { context, device, there } = fakeCast()
  device.there = false
  vi.stubGlobal('chrome', {})
  vi.stubGlobal('cast', {
    framework: { CastContext: { getInstance: () => context } },
  })
  const { result } = await opened()
  expect(result.current.own).toBe(true)
  expect(scripts).toEqual([
    'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1',
  ])
  await act(async () => {
    ;(
      Reflect.get(globalThis, '__onGCastApiAvailable') as (
        there: boolean,
      ) => void
    )(true)
    await Promise.resolve()
  })
  expect(device.options).toMatchObject({
    androidReceiverCompatible: false,
    receiverApplicationId: '0A1B2C3D',
  })
  act(() => void result.current.look())
  act(() => there(true))
  await waitFor(() => expect(result.current.offered).toBe(true))
  act(() => there(false))
  expect(result.current.offered).toBe(false)
})
