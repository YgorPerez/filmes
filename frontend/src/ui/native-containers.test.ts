// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

// What the page says of the containers it opens (#3315). The real Chrome opens
// the clip in `e2e/self-sufficient.e2e.ts`.

/** A browser that says `maybe` to everything, and what it does with the clip. */
async function said(
  brands: string[],
  does?: 'loadeddata' | 'error' | ((video: HTMLMediaElement) => void),
  motor?: boolean,
) {
  const opened = vi.fn<(src: string) => void>()
  vi.stubGlobal('navigator', {
    userAgentData: { brands: brands.map((brand) => ({ brand })) },
  })
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('maybe')
  vi.spyOn(HTMLMediaElement.prototype, 'src', 'set').mockImplementation(
    function (this: HTMLMediaElement, src: string) {
      opened(src)
      if (typeof does === 'function') does(this)
      else if (does) queueMicrotask(() => this.dispatchEvent(new Event(does)))
    },
  )
  const { linkCapabilities } = await import('@filmes/finder/native-containers')
  const ask = linkCapabilities(motor)
  await vi.advanceTimersByTimeAsync(1000)
  await linkCapabilities(motor)
  const { nativeContainers, opensMkv } = await ask
  return { nativeContainers, opensMkv, opened: opened.mock.calls.length }
}

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
})
afterEach(() => {
  delete document.documentElement.dataset.finderExtension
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

/** What `linkCapabilities` says by now, or `waiting`. */
async function now(ask: Promise<{ nativeContainers: string[] }>) {
  let said: string[] | 'waiting' = 'waiting'
  void ask.then(({ nativeContainers }) => (said = nativeContainers))
  await vi.advanceTimersByTimeAsync(0)
  return said
}

test('a clip that says nothing holds one request back, and no other', async () => {
  let clip!: HTMLMediaElement
  await said(['Chromium'], (video) => (clip = video))
  const { linkCapabilities } = await import('@filmes/finder/native-containers')
  expect(await now(linkCapabilities())).toEqual(['mp4', 'webm'])
  // Late, its answer still counts.
  clip.dispatchEvent(new Event('loadeddata'))
  await vi.advanceTimersByTimeAsync(0)
  expect(await now(linkCapabilities())).toEqual(['mkv', 'mp4', 'webm'])
})

test.each([
  ['opens the clip', 'loadeddata', true],
  ['refuses it', 'error', undefined],
] as const)(
  'beside the Motor, a Chromium that %s says it apart from the containers (#6014)',
  async (_, does, opensMkv) => {
    expect(await said(['Chromium'], does, true)).toEqual({
      nativeContainers: ['mp4', 'webm'],
      opensMkv,
      opened: 1,
    })
  },
)

test('the Extension reads no TorBox link, so what the browser opens still counts (#3453)', async () => {
  document.documentElement.dataset.finderExtension = '1.0'
  expect(await said(['Chromium'], 'loadeddata')).toEqual({
    nativeContainers: ['mkv', 'mp4', 'webm'],
    opened: 1,
  })
})
