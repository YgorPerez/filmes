// @vitest-environment happy-dom
// The fonts of an ASS wait for the film, and the lines do not wait for them
// (#6057).
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { readFileSync } from 'node:fs'
import { readBy } from '@filmes/finder/media-reading'
import { externalSubtitles } from '@filmes/finder/web-player'
import { film as filmProps } from './film-props.fixture'
import { useFonts } from './styled-fonts'

const FONT = new Uint8Array([1])
let sound = true

beforeEach(() => {
  vi.useFakeTimers()
  sound = true
  // happy-dom has neither.
  Object.assign(HTMLMediaElement, { NETWORK_IDLE: 1, HAVE_FUTURE_DATA: 3 })
  vi.stubGlobal(
    'FontFace',
    class {
      load = () => (sound ? Promise.resolve() : Promise.reject(new Error()))
    },
  )
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** A film with `ahead` seconds held, and fonts whose readings the test ends. */
function open({
  ahead = 0,
  wanted = true,
  attached = true,
  src = 'blob:film',
  lead = 0,
  here = false,
  at = 0,
} = {}) {
  const video = document.createElement('video')
  const film = { ahead, readyState: 4, networkState: 2, rests: false }
  Object.defineProperties(video, {
    readyState: { get: () => film.readyState },
    duration: { get: () => 1500 },
    currentSrc: { get: () => src },
    currentTime: { get: () => at },
    networkState: { get: () => film.networkState },
    buffered: {
      get: () => ({ length: 1, start: () => 0, end: () => film.ahead }),
    },
  })
  // What the page feeds says by itself whether it rests.
  if (src.startsWith('blob:'))
    readBy(video, { rests: () => film.rests, hold: () => {} })
  const fonts = { held: 0, here, lead, read: vi.fn<typeof read>() }
  type Ends = PromiseWithResolvers<Uint8Array[]> & { signal: AbortSignal }
  const readings: Ends[] = []
  function read(signal: AbortSignal) {
    const ends = Promise.withResolvers<Uint8Array[]>()
    signal.addEventListener('abort', () => ends.reject(signal.reason))
    readings.push({ ...ends, signal })
    return ends.promise
  }
  fonts.read.mockImplementation(read)
  const failed = vi.fn<(reason: string) => void>()
  const subtitle = {
    url: 'ass:3:hash',
    language: 'pt',
    embedded: {
      read: () => Promise.resolve({ script: '' }),
      fonts: attached ? fonts : undefined,
    },
  }
  const hook = renderHook(
    (props: { wanted: boolean }) =>
      useFonts(video, subtitle, props.wanted, failed),
    { initialProps: { wanted } },
  )
  return {
    ...hook,
    film,
    fonts,
    failed,
    readings,
    pass: (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms)),
  }
}

it('waits until the lines came and the film holds enough ahead', async () => {
  const { film, readings, result, rerender, pass } = open({
    ahead: 60,
    wanted: false,
  })
  await pass(5000)
  expect(readings).toHaveLength(0)
  film.ahead = 19
  rerender({ wanted: true })
  await pass(5000)
  expect(readings).toHaveLength(0)
  film.ahead = 21
  await pass(500)
  expect(readings).toHaveLength(1)
  readings[0]!.resolve([FONT])
  await pass(0)
  expect(result.current).toEqual({ ready: [FONT] })
})

it('gives the network back to a film that runs short, and goes on later with no failure', async () => {
  const { film, readings, result, failed, pass } = open({ ahead: 30 })
  await pass(0)
  film.ahead = 11
  await pass(5000)
  expect(readings[0]!.signal.aborted).toBe(false)
  film.ahead = 9
  await pass(500)
  expect(readings[0]!.signal.aborted).toBe(true)
  await pass(20_000)
  expect(readings).toHaveLength(1)
  film.ahead = 21
  await pass(500)
  expect(readings).toHaveLength(2)
  readings[1]!.resolve([FONT])
  await pass(0)
  expect(result.current.ready).toEqual([FONT])
  expect(failed).not.toHaveBeenCalled()
})

it('a seek past what is held stops the reading', async () => {
  const { film, readings, pass } = open({ ahead: 30 })
  await pass(0)
  film.ahead = 0
  film.readyState = 1
  await pass(500)
  expect(readings[0]!.signal.aborted).toBe(true)
})

it('another track or episode leaves no reading behind', async () => {
  const { readings, unmount, failed, pass } = open({ ahead: 30 })
  await pass(0)
  unmount()
  expect(readings[0]!.signal.aborted).toBe(true)
  await pass(60_000)
  expect(readings).toHaveLength(1)
  expect(failed).not.toHaveBeenCalled()
})

it('tells a failure of the network once, by its kind, and tries again with the lines up', async () => {
  const { readings, result, failed, fonts, pass } = open({ ahead: 30 })
  await pass(0)
  readings[0]!.reject(new DOMException('quiet', 'TimeoutError'))
  await pass(1999)
  expect(readings).toHaveLength(1)
  await pass(1)
  expect(readings).toHaveLength(2)
  readings[1]!.reject(new TypeError('https://example.test/film.mkv'))
  await pass(3999)
  expect(readings).toHaveLength(2)
  await pass(1)
  expect(readings).toHaveLength(3)
  // Some of them came: the next wait is a short one again.
  fonts.held = 1000
  readings[2]!.reject(new Error('ass_range'))
  await pass(2000)
  expect(readings).toHaveLength(4)
  expect(result.current).toEqual({})
  expect(failed.mock.calls).toEqual([['ass_font_timeout']])
  readings[3]!.resolve([FONT])
  await pass(0)
  expect(result.current).toEqual({ ready: [FONT] })
})

it.each([
  ['ass_font_size', () => Promise.reject(new Error('ass_size'))],
  ['ass_font_count', () => Promise.reject(new Error('ass_count'))],
  ['ass_font_index', () => Promise.reject(new Error('ass_index'))],
  ['ass_no_fonts', () => Promise.resolve([])],
])('%s is not read again', async (reason, read) => {
  const { film, result, failed, fonts, pass } = open()
  fonts.read.mockImplementation(read)
  await pass(0)
  expect(fonts.read).not.toHaveBeenCalled()
  film.ahead = 30
  await pass(120_000)
  expect(fonts.read).toHaveBeenCalledTimes(1)
  expect(result.current).toEqual({ fault: reason })
  expect(failed.mock.calls).toEqual([[reason]])
})

it('a font the browser refuses is told', async () => {
  sound = false
  const { readings, result, failed, pass } = open({ ahead: 30 })
  await pass(0)
  readings[0]!.resolve([FONT])
  await pass(0)
  expect(result.current).toEqual({ fault: 'ass_font_invalid' })
  expect(failed.mock.calls).toEqual([['ass_font_invalid']])
})

it('a file without attachments has no fonts to wait for', async () => {
  const { result, failed, pass } = open({ attached: false })
  await pass(0)
  expect(result.current).toEqual({ fault: 'ass_no_fonts' })
  expect(failed.mock.calls).toEqual([['ass_no_fonts']])
})

it('fonts before the first picture do not count as film a plain file holds', async () => {
  const src = 'https://example.test/film.mkv'
  // A tenth of 1500 s: the browser tells of 150 s with none of the film here.
  const { film, readings, pass } = open({ ahead: 160, src, lead: 0.1 })
  await pass(5000)
  expect(readings).toHaveLength(0)
  film.ahead = 169
  await pass(500)
  expect(readings).toHaveLength(1)
  film.ahead = 158
  await pass(500)
  expect(readings[0]!.signal.aborted).toBe(true)
  // It holds all it wants for now.
  film.networkState = 1
  await pass(500)
  expect(readings).toHaveLength(2)
})

it('a film whose buffer is full at 12 s lends its link', async () => {
  const { film, readings, pass } = open({ ahead: 12 })
  await pass(30_000)
  expect(readings).toHaveLength(0)
  film.rests = true
  await pass(500)
  expect(readings).toHaveLength(1)
  // It plays on and fills again: no reason to stop.
  film.ahead = 7
  await pass(500)
  expect(readings[0]!.signal.aborted).toBe(false)
  // Under what it can hold, it needs the link.
  film.rests = false
  await pass(500)
  expect(readings[0]!.signal.aborted).toBe(true)
})

it('a film that never holds 10 s lends its link once it went on for 10 s', async () => {
  const { film, readings, pass } = open({ ahead: 5 })
  film.rests = true
  await pass(9500)
  expect(readings).toHaveLength(0)
  // It stood: what it holds may be all there is.
  film.readyState = 2
  await pass(500)
  film.readyState = 4
  await pass(9500)
  expect(readings).toHaveLength(0)
  await pass(500)
  expect(readings).toHaveLength(1)
  film.ahead = 3
  await pass(500)
  expect(readings[0]!.signal.aborted).toBe(false)
  film.ahead = 2.9
  await pass(500)
  expect(readings[0]!.signal.aborted).toBe(true)
  await pass(20_000)
  expect(readings).toHaveLength(1)
})

it('a film that only just fell under 10 s keeps its link', async () => {
  const { film, readings, pass } = open({ ahead: 11 })
  await pass(20_000)
  film.rests = true
  film.ahead = 5
  await pass(9000)
  expect(readings).toHaveLength(0)
})

it('the end of the film is enough film ahead', async () => {
  const { film, readings, pass } = open({ ahead: 1498, at: 1495 })
  await pass(1000)
  expect(readings).toHaveLength(0)
  film.ahead = 1499
  await pass(500)
  expect(readings).toHaveLength(1)
})

it('a film the page feeds is not idle, nor counts its fonts as film', async () => {
  const { film, readings, pass } = open({ ahead: 5, lead: 0.1 })
  film.networkState = 1
  await pass(20_000)
  expect(readings).toHaveLength(0)
  film.ahead = 20
  await pass(500)
  expect(readings).toHaveLength(1)
})

it('fonts that are already here wait for no film', async () => {
  const { readings, result, pass } = open({ ahead: 0, here: true })
  await pass(0)
  readings[0]!.resolve([FONT])
  await pass(0)
  expect(result.current).toEqual({ ready: [FONT] })
})

it('another link to the same file finds its fonts here', async () => {
  const clip = new Uint8Array(readFileSync('e2e/styled.mkv'))
  const fontsOf = async (hash: string, cut: number) => {
    const ends = {
      url: 'https://example.test/film.mkv',
      head: clip.subarray(0, cut),
      tail: clip.subarray(clip.length - 1024),
      size: clip.length,
      fetcher: async (_: unknown, init?: RequestInit) => {
        const range = new Headers(init?.headers).get('range')!
        const [from, to] = range.slice(6).split('-').map(Number)
        return new Response(clip.slice(from, to! + 1), {
          status: 206,
          headers: { 'content-range': `bytes ${from}-${to}/${clip.length}` },
        })
      },
    }
    const inspected = Promise.resolve({
      file: { hash, size: clip.length },
      ends,
    })
    const found = await externalSubtitles(
      filmProps,
      { url: ends.url, next: 0, sources: [], inspected },
      () => {},
    )
    return found.styledSubtitles![0]!.embedded!.fonts!
  }
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('no server')))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  // The head stops inside the attachments.
  const first = await fontsOf('one', 1500)
  expect(first.here).toBe(false)
  await first.read(new AbortController().signal)
  expect((await fontsOf('one', 1500)).here).toBe(true)
  expect((await fontsOf('two', 1500)).here).toBe(false)
})
