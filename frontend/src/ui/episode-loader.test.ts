// @vitest-environment happy-dom
// What the player tells the Motor on this computer with each segment (#5977).
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { tellSpareNetwork } from './episode-loader'

const SESSION = 'http://127.0.0.1:11471/hlsv2/a1b2c3/'

afterEach(() => vi.unstubAllGlobals())

type Setup = (xhr: XMLHttpRequest, url: string) => void

/** A player at 100 s with `ahead` seconds held, and the URL it opens itself
 * for a request; none leaves it to hls.js, as it was asked. */
function player(ahead: number, readyState = 4) {
  const video = document.createElement('video')
  // happy-dom has no such constant.
  vi.stubGlobal('HTMLMediaElement', { HAVE_FUTURE_DATA: 3 })
  Object.defineProperties(video, {
    readyState: { value: readyState },
    currentTime: { value: 100 },
    duration: { value: 1400 },
    currentSrc: { value: 'blob:film' },
    buffered: {
      value: { length: 1, start: () => 0, end: () => 100 + ahead },
    },
  })
  const media = Object.assign(new EventTarget(), {
    engine: null as { config: { xhrSetup?: Setup }; media: unknown } | null,
  })
  const stop = tellSpareNetwork(
    media as unknown as Parameters<typeof tellSpareNetwork>[0],
  )
  // The adapter builds hls.js only when it loads.
  media.engine = { config: {}, media: video }
  media.dispatchEvent(new Event('loadstart'))
  const { config } = media.engine
  function opened(file: string) {
    const open = vi.fn<(method: string, url: string) => void>()
    config.xhrSetup?.({ open } as unknown as XMLHttpRequest, file)
    return open.mock.calls[0]?.[1]
  }
  return { opened, stop }
}

test('says when the film can spare the network', () => {
  const { opened } = player(25)
  expect(opened(SESSION + 'seg31.ts')).toBe(SESSION + 'seg31.ts?spare=1')
  expect(opened(SESSION + 'a1seg31.ts')).toBe(SESSION + 'a1seg31.ts?spare=1')
})

test('says nothing while the film needs it', () => {
  expect(player(19).opened(SESSION + 'seg31.ts')).toBeUndefined()
  // Waiting for a piece it does not have, whatever comes after it.
  expect(player(25, 2).opened(SESSION + 'seg31.ts')).toBeUndefined()
})

test('leaves every other request as it is', () => {
  const { opened } = player(25)
  for (const url of [
    SESSION + 'master.m3u8?mediaURL=x',
    SESSION + 'playlist.m3u8',
    SESSION + 'sub0.vtt',
    'https://example.test/film/seg31.ts',
  ])
    expect(opened(url)).toBeUndefined()
})
