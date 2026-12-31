// @vitest-environment happy-dom
// The fonts of an ASS wait for the film, and the lines do not wait for them
// (#6057).
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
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
} = {}) {
  const video = document.createElement('video')
  const film = { ahead, readyState: 4, networkState: 2 }
  Object.defineProperties(video, {
    readyState: { get: () => film.readyState },
    duration: { get: () => 1500 },
    currentSrc: { get: () => src },
    networkState: { get: () => film.networkState },
    buffered: {
      get: () => ({ length: 1, start: () => 0, end: () => film.ahead }),
    },
  })
  const fonts = { held: 0, lead, read: vi.fn<typeof read>() }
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
