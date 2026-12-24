// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

// What the page says of the containers it opens (#3315). The real Chrome opens
// the clip in `e2e/self-sufficient.e2e.ts`.

/** A browser that says `maybe` to everything, and what it does with the clip. */
async function said(brands: string[], does?: 'loadeddata' | 'error') {
  const opened = vi.fn<(src: string) => void>()
  vi.stubGlobal('navigator', {
    userAgentData: { brands: brands.map((brand) => ({ brand })) },
  })
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('maybe')
  vi.spyOn(HTMLMediaElement.prototype, 'src', 'set').mockImplementation(
    function (this: HTMLMediaElement, src: string) {
      opened(src)
      if (does) queueMicrotask(() => this.dispatchEvent(new Event(does)))
    },
  )
  const { linkCapabilities } = await import('@filmes/finder/native-containers')
  const ask = linkCapabilities()
  await vi.advanceTimersByTimeAsync(1000)
  await linkCapabilities()
  const { nativeContainers } = await ask
  return { nativeContainers, opened: opened.mock.calls.length }
}

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('a Chromium that opened the clip opens an MKV, and is asked once', async () => {
  expect(await said(['Brave', 'Chromium'], 'loadeddata')).toEqual({
    nativeContainers: ['mkv', 'mp4', 'webm'],
    opened: 1,
  })
})

test.each([
  ['a Chromium that refuses it, as Edge does', ['Chromium'], 'error', 1],
  ['any other browser', ['Other'], 'loadeddata', 0],
] as const)('no MKV of %s', async (_, brands, does, opened) => {
  expect(await said([...brands], does)).toEqual({
    nativeContainers: ['mp4', 'webm'],
    opened,
  })
})
